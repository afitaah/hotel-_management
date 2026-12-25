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
 SELECT t.id,t.name,t.code,t.currency,t.active,t.timezone,
 to_char(date_trunc('month',now() AT TIME ZONE t.timezone)+interval '1 month','YYYY-MM') next_month,
 (SELECT coalesce(jsonb_agg(hot ORDER BY hot.name,hot.id),'[]') FROM
   (SELECT h.id,h.name,h.code,h.active,
    (EXISTS(SELECT FROM hotel_agreements a WHERE a.tenant_id=t.id AND a.hotel_id=h.id
      AND coalesce(a.stopped_from,a.ends)>a.starts AND coalesce(a.stopped_from,a.ends)>(now() AT TIME ZONE a.timezone)::date)
     OR EXISTS(SELECT FROM invoice_balances b WHERE b.tenant_id=t.id AND b.hotel_id=h.id AND b.balance>0)) manager_required
    FROM hotels h WHERE h.tenant_id=t.id) hot) hotels,
 (SELECT coalesce(jsonb_agg(m ORDER BY m.name,m.user_id),'[]') FROM (
   SELECT bm.*,coalesce(grant_event.inherited,false) AS inherited,
          grant_event.changed_at,grant_event.change_reason
   FROM billing_members bm LEFT JOIN LATERAL (
     SELECT e.actor IS NULL AS inherited,e.created_at AS changed_at,e.reason AS change_reason
     FROM billing_access_events e WHERE e.tenant_id=bm.tenant_id AND e.hotel_id=bm.hotel_id
       AND e.user_id=bm.user_id AND e.contact_email IS NULL ORDER BY e.id DESC LIMIT 1
   ) grant_event ON true WHERE bm.tenant_id=t.id) m) members,
 (SELECT coalesce(jsonb_agg(term ORDER BY term.starts DESC,term.id),'[]') FROM (
   SELECT a.id,a.hotel_id,a.plan_id,a.payer,a.property_name,a.acceptance,a.coverage,a.group_id,a.grace_days,
   to_char(a.starts,'YYYY-MM') starts,to_char(a.ends,'YYYY-MM') ends,
   to_char(a.stopped_from,'YYYY-MM') stopped_from,
   to_char(date_trunc('month',now() AT TIME ZONE a.timezone),'YYYY-MM') current_month,
   p.name plan,coalesce(a.fixed_share,p.amount)::text amount,p.currency,p.commission_rate::text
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
		// Lock the business first so simultaneous group changes acquire locks in the same order.
		if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,31))", tenant); err != nil {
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
		if op == "billing-access" {
			return changeAccess(ctx, tx, tenant, user, b)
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
			coverage := b.S("coverage")
			if coverage == "" {
				coverage = "hotel"
			}
			ids := []string{hotel}
			if coverage != "hotel" {
				ids = b.A("hotel_ids")
				if (coverage != "company" && coverage != "selected") || len(ids) < 2 {
					return nil, httpx.Bad("Choose at least two branches for shared billing.")
				}
			}
			grace := 0
			if b.N("grace_days") != "" {
				grace, parseErr = strconv.Atoi(b.N("grace_days"))
				if parseErr != nil || grace < 0 || grace > 90 {
					return nil, httpx.Bad("Choose 0 to 90 grace days.")
				}
			}
			if b.S("replace_id") != "" {
				if coverage != "hotel" {
					return nil, httpx.Bad("Replace an individual plan with another individual plan.")
				}
				tag, e := tx.Exec(ctx, `UPDATE hotel_agreements SET stopped_from=$4,stopped_at=now(),stopped_by=$5
   WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3 AND group_id IS NULL AND stopped_from IS NULL AND starts<$4 AND ends>$4
   AND $4::date>date_trunc('month',now() AT TIME ZONE timezone)`, tenant, hotel, b.S("replace_id"), month, user)
				if e != nil {
					return nil, e
				}
				if tag.RowsAffected() != 1 {
					return nil, httpx.Conflict("The current term changed. Review the effective month.")
				}
			}
			err = tx.QueryRow(ctx, scheduleSQL, tenant, hotel, b.S("plan_id"), month, month.AddDate(0, months, 0), evidence, user, b.S("payer"), b.S("property_name"), b.B("room_basis_confirmed"), coverage, ids, grace).Scan(&id)
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, httpx.Conflict("Check coverage, billing managers, currency, acceptance and future start month. Each covered hotel needs a manager.")
			}
		case "stop-agreement":
			err = tx.QueryRow(ctx, `WITH target AS (
 SELECT id,group_id FROM hotel_agreements WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3
 AND coalesce(group_id::text,'')=$6 AND stopped_from IS NULL AND $4::date>=starts AND $4::date<ends
 AND $4::date>date_trunc('month',now() AT TIME ZONE timezone)
 ), changed AS (
 UPDATE hotel_agreements a SET stopped_from=$4,stopped_at=now(),stopped_by=$5 FROM target t
 WHERE a.tenant_id=$1 AND (a.id=t.id OR a.group_id=t.group_id) RETURNING a.id)
 SELECT id::text FROM changed WHERE id=$3`, tenant, hotel, b.S("agreement_id"), month, user, b.S("group_id")).Scan(&id)
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, httpx.Conflict("Review the coverage and choose a future month within the term.")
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
