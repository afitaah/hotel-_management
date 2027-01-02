package reservations

import "hms.local/backend/internal/database"

// SQL statements for this domain. Parameters are bound through pgx.
const sqlGetReservationsSelect = `SELECT b.id,b.reference,b.arrival,b.departure,b.occupants,b.daily_review,b.flexible,
  EXISTS(SELECT FROM stay_extensions se WHERE se.reservation_id=b.id AND se.automatic) renewed,b.checkout_on,b.room_id,
  (SELECT name FROM users WHERE id=b.checked_in_by) checked_in_by,
  (SELECT name FROM users WHERE id=b.checked_out_by) checked_out_by,
  b.nightly_rate,b.status,g.name guest,r.number room,f.id folio_id FROM reservations b JOIN guests g ON g.id=b.guest_id JOIN rooms r ON r.id=b.room_id LEFT JOIN folios f ON f.reservation_id=b.id WHERE b.tenant_id=$1 AND b.hotel_id=$2 ORDER BY b.arrival DESC,b.created_at DESC,b.id LIMIT 500 OFFSET $3`

const sqlPostReservationsInsert = `INSERT INTO reservations(tenant_id,hotel_id,room_id,guest_id,arrival,departure,nightly_rate,occupants,daily_review,flexible)
SELECT $1,$2,r.id,$4,$5::date,$6::date,
  coalesce(
    nullif($7::numeric,0),
    (SELECT rc.rate FROM rate_calendar rc WHERE rc.tenant_id=$1 AND rc.hotel_id=$2 AND rc.type_id=r.type_id AND rc.stay_date=$5::date AND rc.retired_at IS NULL AND ` + database.SpecialPricingSQL + `),
    rt.rate
  ),$8::int,$9::boolean,$10::boolean
FROM rooms r
JOIN room_types rt ON rt.id=r.type_id
JOIN hotels h ON h.id=r.hotel_id
WHERE r.tenant_id=$1 AND r.hotel_id=$2 AND r.id=$3 AND r.active AND rt.active AND h.active
  AND $8::int BETWEEN 1 AND rt.capacity AND $5::date>=h.business_date
  AND NOT EXISTS (SELECT 1 FROM reservations busy WHERE busy.room_id=r.id AND busy.status='CHECKED_IN')
RETURNING id::text, reference`

const sqlCheckReservationTotal = `SELECT coalesce(sum(rate) = $4::numeric, false)
FROM reservation_night_rates WHERE tenant_id=$1 AND hotel_id=$2 AND reservation_id=$3`

const sqlPostReservationsInsert2 = `INSERT INTO folios(tenant_id,hotel_id,reservation_id) VALUES($1,$2,$3)`

// Snapshot each stay night from calendar/type rate, or a permitted flat override ($4).
const sqlPostReservationNightRates = `INSERT INTO reservation_night_rates(tenant_id,hotel_id,reservation_id,stay_date,rate)
SELECT $1,$2,$3::uuid,d::date,
  CASE WHEN $4::numeric > 0 THEN $4::numeric
  ELSE coalesce(
    (SELECT rc.rate FROM rate_calendar rc
      JOIN rooms r ON r.id=$5 AND r.tenant_id=$1 AND r.hotel_id=$2
      WHERE rc.tenant_id=$1 AND rc.hotel_id=$2 AND rc.type_id=r.type_id AND rc.stay_date=d::date AND rc.retired_at IS NULL AND ` + database.SpecialPricingSQL + `),
    (SELECT rt.rate FROM rooms r JOIN room_types rt ON rt.id=r.type_id
      WHERE r.tenant_id=$1 AND r.hotel_id=$2 AND r.id=$5)
  ) END
FROM generate_series($6::date, ($7::date - 1), interval '1 day') d`

const sqlPostCancelUpdate = `UPDATE reservations b SET status=$4 WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND b.id=$3 AND b.status='CONFIRMED' AND (SELECT coalesce(sum(CASE WHEN e.kind='CHARGE' THEN e.amount ELSE -e.amount END),0) FROM folios f JOIN folio_entries e ON e.folio_id=f.id WHERE f.reservation_id=b.id)=0 AND ($4='CANCELLED' OR b.arrival<=(SELECT business_date FROM hotels WHERE id=$2))`

const sqlPostCancelUpdate2 = `UPDATE folios SET closed=true WHERE tenant_id=$1 AND hotel_id=$2 AND reservation_id=$3`

// Diagnose and claim the room in the same statement under the hotel lock.
const sqlPostCheckInUpdate = `WITH review AS (
 SELECT b.id,b.arrival, CASE
   WHEN b.status <> 'CONFIRMED' THEN 'Only confirmed reservations can check in. Refresh the booking register.'
   WHEN NOT h.active THEN 'The hotel is inactive.'
   WHEN b.arrival > (now() AT TIME ZONE t.timezone)::date THEN 'Arrival is scheduled for ' || b.arrival::text || '. Check in on the arrival date.'
   WHEN b.arrival < h.business_date THEN 'Arrival falls before the open business date. Review the reservation dates.'
   WHEN b.arrival <> h.business_date AND b.arrival <> (now() AT TIME ZONE t.timezone)::date THEN 'Arrival is ' || b.arrival::text || ' but the business date is ' || h.business_date::text || '. Review Night audit before check-in.'
   WHEN NOT r.active OR NOT rt.active THEN 'Room ' || r.number || ' or its room type is inactive.'
   WHEN EXISTS (SELECT FROM reservations busy WHERE busy.room_id=r.id AND busy.status='CHECKED_IN')
     THEN 'Room ' || r.number || ' is occupied. The current guest must check out first.'
   WHEN r.housekeeping <> 'CLEAN' THEN 'Room ' || r.number || ' is not ready. Ask housekeeping to mark it clean.'
   WHEN rt.capacity < b.occupants THEN 'Room ' || r.number || ' allows up to ' || rt.capacity::text || ' guests. Choose a larger room.'
   ELSE '' END AS problem
 FROM reservations b JOIN rooms r ON r.id=b.room_id JOIN room_types rt ON rt.id=r.type_id
 JOIN hotels h ON h.id=b.hotel_id JOIN tenants t ON t.id=b.tenant_id
 WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND b.id=$3
 FOR UPDATE OF b,r,rt
), claimed AS (
 UPDATE reservations b SET status='CHECKED_IN',checked_in_by=$4
 FROM review v WHERE b.id=v.id AND b.status='CONFIRMED' AND v.problem=''
 RETURNING b.id
)
SELECT v.problem, c.id IS NOT NULL, v.arrival::text FROM review v LEFT JOIN claimed c ON c.id=v.id`

const sqlPostCheckOutSelect = `SELECT
 totals.charges=totals.paid,
 b.room_id::text,b.departure::text,d.checkout_day::text,f.id::text,
 pending.dates,pending.amount::text,totals.charges::text,totals.paid::text,
 pending.closed_day
 FROM reservations b JOIN hotels h ON h.id=b.hotel_id JOIN tenants t ON t.id=b.tenant_id
 JOIN folios f ON f.reservation_id=b.id
 CROSS JOIN LATERAL (SELECT CASE WHEN b.arrival>h.business_date OR b.flexible
 OR EXISTS(SELECT FROM stay_extensions se WHERE se.reservation_id=b.id AND se.automatic) THEN
 (now() AT TIME ZONE t.timezone)::date ELSE h.business_date END AS checkout_day) d
 CROSS JOIN LATERAL (
 SELECT coalesce(sum(amount) FILTER (WHERE kind='CHARGE'),0) charges,
        coalesce(sum(amount) FILTER (WHERE kind='PAYMENT'),0) paid
 FROM folio_entries WHERE folio_id=f.id
 ) totals
 CROSS JOIN LATERAL (
 SELECT array_agg(n.stay_date::text ORDER BY n.stay_date) dates,
        coalesce(sum(n.rate),0) amount,coalesce(bool_or(n.stay_date<h.business_date),false) closed_day
 FROM reservation_night_rates n WHERE n.reservation_id=b.id AND n.rate>0
 AND n.stay_date>=b.arrival AND n.stay_date<least(d.checkout_day,b.departure)
 AND NOT EXISTS (SELECT FROM folio_entries e WHERE e.folio_id=f.id AND e.kind='CHARGE'
 AND e.reference='NIGHT-'||b.id::text||'-'||n.stay_date::text)
 ) pending
 WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND b.id=$3 AND b.status='CHECKED_IN' AND NOT f.closed`

const sqlPostCheckOutUpdate = `UPDATE reservations SET status='CHECKED_OUT',checkout_on=$4::date,checked_out_by=$5 WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3`

const sqlPostCheckOutUpdate2 = `UPDATE folios SET closed=true WHERE tenant_id=$1 AND hotel_id=$2 AND reservation_id=$3`

const sqlPostCheckOutUpdate3 = `UPDATE rooms SET housekeeping='DIRTY' WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3`

const sqlPostCheckOutInsert = `INSERT INTO housekeeping_tasks(tenant_id,hotel_id,room_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`
