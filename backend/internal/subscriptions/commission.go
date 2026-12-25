package subscriptions

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func planPrice(b request.Input) (string, string, bool) {
	fixed, rate := b.N("amount"), b.N("commission_rate")
	if rate == "" {
		rate = "0"
	}
	if !price.MatchString(fixed) || !price.MatchString(rate) {
		return "", "", false
	}
	whole, fraction, _ := strings.Cut(rate, ".")
	percent, err := strconv.ParseInt(whole+(fraction + "00")[:2], 10, 64)
	if err != nil || percent > 10000 {
		return "", "", false
	}
	hasFixed := strings.Trim(fixed, "0.") != ""
	switch b.S("model") {
	case "", "fixed":
		return fixed, rate, hasFixed && percent == 0
	case "commission":
		return fixed, rate, !hasFixed && percent > 0
	case "hybrid":
		return fixed, rate, hasFixed && percent > 0
	}
	return "", "", false
}

// Reconcile in both directions. A missing stay night and a stray manual ROOM
// entry must both block the quote. Check-in posts the first night even for a
// same-day departure. Complimentary nights have no ledger entry.
const roomBasis = `WITH days AS (
 SELECT $3::date+i AS day FROM generate_series(0,(($3::date+interval '1 month')::date-$3::date)-1) i
), expected AS (
 SELECT d.day,b.id,f.id AS folio,coalesce(n.rate,b.nightly_rate) AS rate
 FROM days d JOIN reservations b ON b.tenant_id=$1 AND b.hotel_id=$2
 AND b.status IN ('CHECKED_IN','CHECKED_OUT') AND b.arrival<=d.day
 AND d.day<least(b.departure,greatest(b.arrival+1,coalesce(b.checkout_on,b.departure)))
 LEFT JOIN folios f ON f.tenant_id=$1 AND f.hotel_id=$2 AND f.reservation_id=b.id
 LEFT JOIN reservation_night_rates n ON n.tenant_id=$1 AND n.hotel_id=$2
 AND n.reservation_id=b.id AND n.stay_date=d.day
 WHERE coalesce(n.rate,b.nightly_rate)>0
), posted AS (
 SELECT e.* FROM folio_entries e JOIN days d ON d.day=e.business_date
 WHERE e.tenant_id=$1 AND e.hotel_id=$2 AND e.kind='CHARGE' AND e.category='ROOM'
), matched AS (
 SELECT x.day,e.id,e.amount,x.id AS stay
 FROM expected x FULL JOIN posted e ON e.business_date=x.day AND e.folio_id=x.folio
 AND e.reference='NIGHT-'||x.id::text||'-'||x.day::text AND e.amount=x.rate AND e.reversal_of IS NULL
), daily AS (
 SELECT day,count(*) AS nights,sum(amount)::text AS sales FROM matched WHERE day IS NOT NULL GROUP BY day
), totals AS (
 SELECT count(*) AS nights,coalesce(sum(amount),0.00) AS base,
 count(*) FILTER(WHERE id IS NULL OR stay IS NULL) AS errors,
 coalesce(string_agg(id::text||':'||day::text||':'||amount::text,',' ORDER BY id),'') AS sources
 FROM matched
)
SELECT (SELECT count(*) FROM days d LEFT JOIN night_audits a ON a.tenant_id=$1 AND a.hotel_id=$2
 AND a.business_date=d.day WHERE a.business_date IS NULL),
 (SELECT business_date>=($3::date+interval '1 month')::date FROM hotels WHERE tenant_id=$1 AND id=$2),
 errors,nights,base::text,round(base*$4::numeric/100,2)::text,
 ($5::numeric+round(base*$4::numeric/100,2))::text,
 encode(sha256(convert_to(concat_ws('|',$6::text,$3::date,$4::numeric,$5::numeric,sources),'UTF8')),'hex'),
 (SELECT coalesce(jsonb_agg(daily ORDER BY day),'[]') FROM daily) FROM totals`

type calculation struct {
	Fixed      string          `json:"fixed"`
	Rate       string          `json:"commission_rate"`
	Sales      string          `json:"room_sales"`
	Nights     int             `json:"charged_nights"`
	Commission string          `json:"commission_amount"`
	Total      string          `json:"total"`
	Daily      json.RawMessage `json:"daily_sales"`
	Digest     *string         `json:"quote_id"`
	Saved      *comparison     `json:"saved,omitempty"`
}

type comparison struct {
	Amount  string `json:"amount"`
	Delta   string `json:"delta"`
	Changed bool   `json:"changed"`
}

func calculate(ctx context.Context, tx pgx.Tx, tenant, hotel, agreement string, month time.Time) (calculation, error) {
	var q calculation
	err := tx.QueryRow(ctx, `SELECT coalesce(a.fixed_share,p.amount)::text,p.commission_rate::text
 FROM hotel_agreements a JOIN subscription_plans p ON p.id=a.plan_id
 WHERE a.tenant_id=$1 AND a.hotel_id=$2 AND a.id=$3 AND a.starts<=$4::date
 AND $4::date<coalesce(a.stopped_from,a.ends) AND $4::date<date_trunc('month',now() AT TIME ZONE a.timezone)`, tenant, hotel, agreement, month).Scan(&q.Fixed, &q.Rate)
	if errors.Is(err, pgx.ErrNoRows) {
		return q, httpx.Conflict("Only completed months covered by this agreement can be drafted.")
	}
	if err != nil {
		return q, err
	}
	q.Total, q.Sales, q.Commission = q.Fixed, "0.00", "0.00"
	if q.Rate == "0.00" {
		return q, nil
	}
	var missing, unmatched int
	var closed bool
	err = tx.QueryRow(ctx, roomBasis, tenant, hotel, month, q.Rate, q.Fixed, agreement).Scan(&missing, &closed, &unmatched, &q.Nights, &q.Sales, &q.Commission, &q.Total, &q.Digest, &q.Daily)
	if err != nil {
		return q, err
	}
	if missing != 0 || !closed {
		return q, httpx.Conflict(fmt.Sprintf("Finish night audit through %s. Days without a closing record: %d.", month.Format("January 2006"), missing))
	}
	if unmatched != 0 {
		return q, httpx.Conflict("Room postings do not match stayed nights and booked rates. Reconcile this month before billing.")
	}
	if !price.MatchString(q.Total) {
		return q, httpx.Conflict("The calculated fee exceeds the supported invoice amount.")
	}
	return q, nil
}

func draft(ctx context.Context, tx pgx.Tx, tenant, hotel, user string, month time.Time, b request.Input, preview, sales bool) (any, error) {
	agreement := b.S("agreement_id")
	var id string
	if !preview {
		err := tx.QueryRow(ctx, `SELECT id::text FROM subscription_drafts WHERE tenant_id=$1 AND hotel_id=$2 AND agreement_id=$3 AND service_month=$4`, tenant, hotel, agreement, month).Scan(&id)
		if err == nil {
			return map[string]string{"id": id}, nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return nil, err
		}
	}
	if !sales {
		var fixed bool
		err := tx.QueryRow(ctx, `SELECT p.commission_rate=0 FROM hotel_agreements a JOIN subscription_plans p ON p.id=a.plan_id
   WHERE a.tenant_id=$1 AND a.hotel_id=$2 AND a.id=$3`, tenant, hotel, agreement).Scan(&fixed)
		if err != nil {
			return nil, err
		}
		if !fixed {
			return nil, httpx.Denied()
		}
	}
	q, err := calculate(ctx, tx, tenant, hotel, agreement, month)
	if err != nil {
		return nil, err
	}
	if preview {
		if q.Digest != nil {
			var saved comparison
			err = tx.QueryRow(ctx, `SELECT amount::text,($5::numeric-amount)::text,source_digest IS DISTINCT FROM $6
				FROM subscription_drafts WHERE tenant_id=$1 AND hotel_id=$2 AND agreement_id=$3 AND service_month=$4`,
				tenant, hotel, agreement, month, q.Total, *q.Digest).Scan(&saved.Amount, &saved.Delta, &saved.Changed)
			if err == nil {
				q.Saved = &saved
			} else if !errors.Is(err, pgx.ErrNoRows) {
				return nil, err
			}
		}
		return q, nil
	}
	if q.Digest != nil && (b.S("quote_id") != *q.Digest || !b.B("verified")) {
		return nil, httpx.Conflict("Review the latest room sales and confirm the calculation before saving.")
	}
	err = tx.QueryRow(ctx, `INSERT INTO subscription_drafts(tenant_id,hotel_id,agreement_id,service_month,
 payer,property_name,plan_name,currency,amount,created_by,commission_rate,room_sales,commission_amount,charged_nights,daily_sales,source_digest)
 SELECT a.tenant_id,a.hotel_id,a.id,$4,a.payer,a.property_name,p.name,p.currency,$5,$6,p.commission_rate,$7,$8,$9,$10,$11
 FROM hotel_agreements a JOIN subscription_plans p ON p.id=a.plan_id
 WHERE a.tenant_id=$1 AND a.hotel_id=$2 AND a.id=$3 RETURNING id::text`,
		tenant, hotel, agreement, month, q.Total, user, q.Sales, q.Commission, q.Nights, q.Daily, q.Digest).Scan(&id)
	return map[string]string{"id": id}, err
}

func verifyDraft(ctx context.Context, tx pgx.Tx, tenant, hotel, id string, sales bool) error {
	var agreement string
	var digest *string
	var month time.Time
	var positive bool
	err := tx.QueryRow(ctx, `SELECT agreement_id::text,service_month,source_digest,amount>0 FROM subscription_drafts
 WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3`, tenant, hotel, id).Scan(&agreement, &month, &digest, &positive)
	if err != nil {
		return err
	}
	if !positive {
		return httpx.Conflict("No fee is due for this month.")
	}
	if digest == nil {
		return nil
	}
	if !sales {
		return httpx.Denied()
	}
	if _, err = tx.Exec(ctx, "SELECT id FROM hotels WHERE tenant_id=$1 AND id=$2 FOR UPDATE", tenant, hotel); err != nil {
		return err
	}
	q, err := calculate(ctx, tx, tenant, hotel, agreement, month)
	if err != nil {
		return err
	}
	if q.Digest == nil || *q.Digest != *digest {
		return httpx.Conflict("Room postings changed after review. Reconcile the saved draft before issuing.")
	}
	return nil
}
