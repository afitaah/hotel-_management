package reservations

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/billing"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

// Only the additional nights are priced. A later tariff change invalidates the quote.
const extensionQuote = `WITH nights AS (
 SELECT b.departure+n AS day,coalesce(rc.rate,rt.rate) AS price,h.business_date
 FROM reservations b
 JOIN hotels h ON h.id=b.hotel_id AND h.active
 JOIN folios f ON f.reservation_id=b.id AND NOT f.closed
 JOIN rooms r ON r.id=b.room_id AND r.active
 JOIN room_types rt ON rt.id=r.type_id AND rt.active
 CROSS JOIN generate_series(0, $5::date-$4::date-1) n
 LEFT JOIN rate_calendar rc ON rc.tenant_id=b.tenant_id AND rc.hotel_id=b.hotel_id
   AND rc.type_id=r.type_id AND rc.stay_date=b.departure+n AND rc.retired_at IS NULL AND ` + database.SpecialPricingSQL + `
 WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND b.id=$3 AND b.status='CHECKED_IN'
   AND b.departure=$4::date AND b.departure>=h.business_date
   AND NOT EXISTS (SELECT 1 FROM reservations other WHERE other.room_id=b.room_id
     AND other.id<>b.id AND other.status IN ('CONFIRMED','CHECKED_IN')
     AND other.arrival<$5::date AND other.departure>b.departure)
)
SELECT jsonb_build_object('total',sum(price)::text,
 'business_date',min(business_date),'due_now',coalesce(sum(price) FILTER (WHERE day=business_date),0)::text,
 'nights',jsonb_agg(jsonb_build_object('date',day,'rate',price::text) ORDER BY day))::text
FROM nights HAVING count(*)>0`

func Extension(ctx context.Context, tx pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t, h, id := s.Tenant, s.Hotel, b.S("id")
	old, next := b.S("previous_departure"), b.S("departure")
	start, e1 := time.Parse(time.DateOnly, old)
	end, e2 := time.Parse(time.DateOnly, next)
	if e1 != nil || e2 != nil || !end.After(start) || end.After(start.AddDate(0, 0, 366)) {
		return nil, httpx.Bad("Choose a later departure, up to 366 extra nights per extension.")
	}
	commit := op == "extend-stay"
	key := b.S("request_id")
	if commit {
		if key == "" || !json.Valid(b["quote"]) {
			return nil, httpx.Bad("Review the extension quote before confirming.")
		}
		if err := database.LockHotel(ctx, tx, t, h); err != nil {
			return nil, err
		}
		var same bool
		err := tx.QueryRow(ctx, `SELECT reservation_id=$4 AND actor=$5 AND previous_departure=$6::date
   AND departure=$7::date AND quote=$8::jsonb FROM stay_extensions
   WHERE tenant_id=$1 AND hotel_id=$2 AND request_id=$3`, t, h, key, id, s.User.ID, old, next, string(b["quote"])).Scan(&same)
		if err == nil {
			if !same {
				return nil, httpx.Conflict("This request was already used for another extension.")
			}
			return map[string]any{"ok": true, "idempotent": true}, nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return nil, err
		}
	}
	var quote string
	err := tx.QueryRow(ctx, extensionQuote, t, h, id, old, next).Scan(&quote)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, httpx.Conflict("Stay changed or room unavailable. Refresh and check other rooms before continuing.")
	}
	if err != nil {
		return nil, err
	}
	if !commit {
		return json.RawMessage(quote), nil
	}
	return saveExtension(ctx, tx, s, id, old, next, key, quote, string(b["quote"]), false)
}

func saveExtension(ctx context.Context, tx pgx.Tx, s access.Scope, id, old, next, key, quote, expected string, automatic bool) (any, error) {
	t, h := s.Tenant, s.Hotel
	var room string
	err := tx.QueryRow(ctx, `UPDATE reservations SET departure=$5::date
  WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3 AND departure=$4::date AND status='CHECKED_IN'
  AND $6::jsonb=$7::jsonb RETURNING room_id::text`, t, h, id, old, next, quote, expected).Scan(&room)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, httpx.Conflict("The price or date changed. Reopen the extension to review it.")
	}
	if err != nil {
		return nil, err
	}
	if _, err = database.Exec(ctx, tx, sqlPostReservationNightRates, t, h, id, "0", room, old, next); err != nil {
		return nil, err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO stay_extensions(tenant_id,hotel_id,reservation_id,request_id,actor,previous_departure,departure,quote,automatic)
 VALUES($1,$2,$3,$4,$5,$6::date,$7::date,$8::jsonb,$9)`, t, h, id, key, s.User.ID, old, next, quote, automatic); err != nil {
		return nil, err
	}
	var summary struct {
		BusinessDate string `json:"business_date"`
		Total        string `json:"total"`
	}
	if err = json.Unmarshal([]byte(quote), &summary); err != nil {
		return nil, err
	}
	if automatic || old == summary.BusinessDate {
		if _, err = billing.PostStayNight(ctx, tx, t, h, s.User.ID, id, old); err != nil {
			return nil, err
		}
	}
	return map[string]any{"ok": true, "before": map[string]any{"departure": old}, "after": map[string]any{"departure": next, "additional_total": summary.Total}}, nil
}
