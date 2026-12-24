// Package subscriptions manages platform terms and billing independently of guest ledgers.
package subscriptions

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

const Summary = `SELECT to_jsonb(s) FROM (
 SELECT t.id,t.name,t.currency,t.active,t.timezone,
 to_char(date_trunc('month',now() AT TIME ZONE t.timezone)+interval '1 month','YYYY-MM') next_month,
 (SELECT coalesce(jsonb_agg(hot ORDER BY hot.name,hot.id),'[]') FROM
   (SELECT id,name,code,active FROM hotels WHERE tenant_id=t.id) hot) hotels,
 (SELECT coalesce(jsonb_agg(term ORDER BY term.starts DESC,term.id),'[]') FROM (
   SELECT a.id,a.hotel_id,a.plan_id,a.payer,a.property_name,a.acceptance,
   to_char(a.starts,'YYYY-MM') starts,to_char(a.ends,'YYYY-MM') ends,
   to_char(a.stopped_from,'YYYY-MM') stopped_from,
   to_char(date_trunc('month',now() AT TIME ZONE a.timezone),'YYYY-MM') current_month,
   p.name plan,p.amount::text amount,p.currency,p.commission_rate::text
   FROM hotel_agreements a JOIN subscription_plans p ON p.id=a.plan_id AND p.country=$2
   WHERE a.tenant_id=t.id) term) agreements,
 (SELECT coalesce(jsonb_agg(d ORDER BY d.month DESC,d.id),'[]') FROM (
   SELECT id,hotel_id,agreement_id,property_name,payer,plan_name,currency,amount::text amount,commission_amount::text,commission_rate::text,
   to_char(service_month,'YYYY-MM') AS month FROM subscription_drafts WHERE tenant_id=t.id) d) drafts
 FROM tenants t WHERE t.id=$1 AND t.country=$2 AND NOT t.smoke_test
) s`

func Plans(ctx context.Context, tx pgx.Tx, country string) (json.RawMessage, error) {
	return database.List(ctx, tx, `SELECT id,name,currency,amount::text amount,commission_rate::text FROM subscription_plans
 WHERE country=$1 ORDER BY currency,name`, country)
}

var price = regexp.MustCompile(`^[0-9]{1,12}(\.[0-9]{1,2})?$`)

func Save(ctx context.Context, tx pgx.Tx, country, user, op string, b request.Input, sales bool) (any, error) {
	var id string
	var err error
	if op == "subscription-plan" {
		name, currency := b.S("name"), b.S("currency")
		amount, rate, valid := planPrice(b)
		if name == "" || len([]rune(name)) > 80 || !valid {
			return nil, httpx.Bad("Check the name, fixed fee and commission. Variable rates must be above 0% and at most 100%. Use up to two decimals.")
		}
		err = tx.QueryRow(ctx, `INSERT INTO subscription_plans(country,currency,name,amount,created_by,commission_rate)
   SELECT $1,$2,$3,$4::numeric,$5,$6::numeric WHERE $2::text IN ('ETB','USD') AND EXISTS
   (SELECT FROM tenants WHERE country=$1 AND currency::text=$2 AND NOT smoke_test) RETURNING id::text`,
			country, currency, name, amount, user, rate).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, httpx.Bad("Choose a supported currency used by a registered business.")
		}
	} else {
		tenant, hotel := b.S("tenant_id"), b.S("hotel_id")
		if tenant == "" || hotel == "" {
			return nil, httpx.Bad("Choose a hotel.")
		}
		if err = database.SetTenant(ctx, tx, tenant); err != nil {
			return nil, err
		}
		// Serialize changes per hotel. Recheck country and property together, including
		// for requests that target an old agreement after a hotel was suspended.
		var eligible bool
		err = tx.QueryRow(ctx, `SELECT t.active AND h.active FROM tenants t JOIN hotels h ON h.tenant_id=t.id
   WHERE t.id=$1 AND h.id=$2 AND t.country=$3 AND NOT t.smoke_test FOR UPDATE OF h`, tenant, hotel, country).Scan(&eligible)
		if err != nil {
			return nil, err
		}
		month, parseErr := time.Parse("2006-01", b.S("month"))
		if parseErr != nil || month.Year() < 1 || month.Year() > 9993 {
			return nil, httpx.Bad("Choose a valid service month.")
		}
		switch op {
		case "agreement":
			months, parseErr := strconv.Atoi(b.N("months"))
			evidence := b.S("acceptance")
			if !eligible || parseErr != nil || months < 1 || months > 60 || len([]rune(evidence)) < 3 || len([]rune(evidence)) > 200 || !b.B("accepted") {
				return nil, httpx.Bad("Choose an active hotel, a term of 1–60 months and confirm the owner's acceptance reference.")
			}
			err = tx.QueryRow(ctx, `INSERT INTO hotel_agreements(tenant_id,hotel_id,plan_id,payer,property_name,timezone,starts,ends,acceptance,created_by)
     SELECT t.id,h.id,p.id,t.name,h.name,t.timezone,$4::date,$5::date,$6,$7
     FROM hotels h JOIN tenants t ON t.id=h.tenant_id
     JOIN subscription_plans p ON p.id=$3 AND p.country=t.country AND p.currency=t.currency
     WHERE t.id=$1 AND h.id=$2 AND t.active AND h.active
     AND $4::date>date_trunc('month',now() AT TIME ZONE t.timezone)
     AND t.name=$8 AND h.name=$9 AND (p.commission_rate=0 OR $10::boolean) RETURNING id::text`,
				tenant, hotel, b.S("plan_id"), month, month.AddDate(0, months, 0), evidence, user, b.S("payer"), b.S("property_name"), b.B("room_basis_confirmed")).Scan(&id)
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, httpx.Conflict("Check the plan currency, hotel, payer and room sales terms. Start with the next full month or later.")
			}
		case "stop-agreement":
			err = tx.QueryRow(ctx, `UPDATE hotel_agreements SET stopped_from=$4,stopped_at=now(),stopped_by=$5
    WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3 AND stopped_from IS NULL
    AND $4::date>=starts AND $4::date<ends AND $4::date>date_trunc('month',now() AT TIME ZONE timezone)
    RETURNING id::text`, tenant, hotel, b.S("agreement_id"), month, user).Scan(&id)
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, httpx.Conflict("Choose a future month within an agreement that has not already been stopped.")
			}
		case "subscription-draft", "subscription-quote":
			return draft(ctx, tx, tenant, hotel, user, month, b, op == "subscription-quote", sales)
		default:
			return nil, httpx.Denied()
		}
	}
	var pe *pgconn.PgError
	if errors.As(err, &pe) {
		if pe.Code == "23P01" {
			return nil, httpx.Conflict("This hotel already has an agreement during those months.")
		}
		if pe.Code == "23505" {
			return nil, httpx.Conflict("Use another plan name for this currency. Existing prices are preserved.")
		}
	}
	if err != nil {
		return nil, err
	}
	return map[string]string{"id": id}, nil
}
