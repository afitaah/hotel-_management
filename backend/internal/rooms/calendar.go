package rooms

import (
	"context"

	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

// Calendar supplements anonymous room inventory. Never derive past prices from today's rates.
func Calendar(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	if !access.Has(s, "reservations.view") {
		return nil, httpx.Denied()
	}
	return database.List(c, x, calendarSQL, s.Tenant, s.Hotel, access.Has(s, "guests.view"), access.Has(s, "folios.view"), access.Has(s, "night_audit.view"))
}

// A row per date (even if empty) lets the client distinguish a closed night from a gap.
// The departure night is excluded. Current in-house guests remain blocked until checkout.
const calendarSQL = `WITH days AS (
 SELECT (now() AT TIME ZONE t.timezone)::date + n AS night,t.timezone,n
 FROM tenants t CROSS JOIN generate_series(-28,13) n WHERE t.id=$1
)
SELECT d.night AS day, a.business_date IS NOT NULL AS closed,
 CASE WHEN $5 THEN a.closed_at AT TIME ZONE d.timezone END AS closed_at,
 b.room_id,b.reference,b.status,b.arrival,b.departure,b.checkout_on,
 CASE WHEN $3 THEN g.name END AS guest,
 nr.rate AS agreed,
 CASE WHEN $4 THEN e.amount END AS posted,
 CASE WHEN $4 THEN reversal.id IS NOT NULL END AS reversed
FROM days d
LEFT JOIN reservations b ON b.tenant_id=$1 AND b.hotel_id=$2 AND b.arrival<=d.night AND (
 (b.status='CHECKED_OUT' AND d.n<0 AND d.night<coalesce(b.checkout_on,b.departure))
 OR b.status='CHECKED_IN'
 OR (b.status='CONFIRMED' AND d.n>=0 AND d.night<b.departure))
LEFT JOIN guests g ON g.tenant_id=$1 AND g.id=b.guest_id
LEFT JOIN night_audits a ON a.tenant_id=$1 AND a.hotel_id=$2 AND a.business_date=d.night
LEFT JOIN reservation_night_rates nr ON nr.tenant_id=$1 AND nr.hotel_id=$2 AND nr.reservation_id=b.id AND nr.stay_date=d.night
LEFT JOIN folios f ON f.tenant_id=$1 AND f.hotel_id=$2 AND f.reservation_id=b.id
LEFT JOIN folio_entries e ON e.tenant_id=$1 AND e.hotel_id=$2 AND e.folio_id=f.id
 AND e.reference='NIGHT-'||b.id::text||'-'||d.night::text AND e.kind='CHARGE' AND e.category='ROOM'
LEFT JOIN folio_entries reversal ON reversal.tenant_id=$1 AND reversal.hotel_id=$2 AND reversal.reversal_of=e.id
ORDER BY d.night,b.room_id,b.status`
