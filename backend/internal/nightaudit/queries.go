package nightaudit

import "hms.local/backend/internal/database"

// SQL statements for this domain. Parameters are bound through pgx.
const sqlGetNightAuditSelect = `SELECT business_date,closed_at FROM night_audits WHERE tenant_id=$1 AND hotel_id=$2 ORDER BY business_date DESC LIMIT 100`

// A charge belongs to its service night, even when posted at check-in before closing.
const sqlHistoryWithRooms = `WITH recent AS (
 SELECT business_date,closed_at FROM night_audits WHERE tenant_id=$1 AND hotel_id=$2
 ORDER BY business_date DESC LIMIT 100
), nights AS (
 SELECT e.business_date,jsonb_agg(jsonb_build_object(
   'room',r.number,'guest',g.name,'amount',e.amount,'reference',b.reference
 ) ORDER BY r.number,b.reference) AS rooms
 FROM recent a
 JOIN folio_entries e ON e.business_date=a.business_date AND e.tenant_id=$1 AND e.hotel_id=$2
 JOIN folios f ON f.id=e.folio_id AND f.tenant_id=$1 AND f.hotel_id=$2
 JOIN reservations b ON b.id=f.reservation_id AND b.tenant_id=$1 AND b.hotel_id=$2
 JOIN rooms r ON r.id=b.room_id
 JOIN guests g ON g.id=b.guest_id
 WHERE e.kind='CHARGE' AND e.category='ROOM'
 AND e.reference='NIGHT-'||b.id::text||'-'||e.business_date::text
 GROUP BY e.business_date
)
SELECT a.business_date,a.closed_at,coalesce(n.rooms,'[]'::jsonb) AS rooms
FROM recent a LEFT JOIN nights n USING(business_date) ORDER BY a.business_date DESC`

// Show actual postings separately from estimates for the open day.
const sqlPostedStays = `SELECT b.id, e.business_date, e.amount
 FROM reservations b JOIN folio_entries e ON e.tenant_id=b.tenant_id AND e.hotel_id=b.hotel_id
 AND e.reference='NIGHT-'||b.id::text||'-'||greatest(b.arrival,$3::date)::text
 AND e.business_date=greatest(b.arrival,$3::date) AND e.kind='CHARGE' AND e.category='ROOM'
 WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND b.status='CHECKED_IN'`

const sqlPostNightAuditSelect = `SELECT h.business_date::text,h.business_date < (now() AT TIME ZONE t.timezone)::date,(SELECT count(*) FROM reservations b WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND ((b.status='CONFIRMED' AND b.arrival<=h.business_date) OR (b.status='CHECKED_IN' AND (b.departure<h.business_date OR (b.departure=h.business_date AND NOT b.flexible))))) FROM hotels h JOIN tenants t ON t.id=h.tenant_id WHERE h.tenant_id=$1 AND h.id=$2`

const sqlPostNightAuditInsert = `INSERT INTO night_audits(tenant_id,hotel_id,business_date,closed_by) VALUES($1,$2,$3::date,$4)`

const sqlPostNightAuditUpdate = `UPDATE hotels SET business_date=business_date+1 WHERE tenant_id=$1 AND id=$2`

// Existing nights use the booking snapshot. Only renewals use a current tariff.
const sqlPendingCharges = `SELECT r.number AS room, b.departure=$3::date AS renewal,
 CASE WHEN b.departure=$3::date THEN coalesce(rc.rate,rt.rate)
      ELSE coalesce(nr.rate,b.nightly_rate) END AS amount
 FROM reservations b
 JOIN rooms r ON r.id=b.room_id
 JOIN room_types rt ON rt.id=r.type_id
 JOIN folios f ON f.reservation_id=b.id AND NOT f.closed
 LEFT JOIN reservation_night_rates nr ON nr.tenant_id=$1 AND nr.hotel_id=$2
   AND nr.reservation_id=b.id AND nr.stay_date=$3::date
 LEFT JOIN rate_calendar rc ON rc.tenant_id=$1 AND rc.hotel_id=$2
   AND rc.type_id=r.type_id AND rc.stay_date=$3::date AND rc.retired_at IS NULL AND ` + database.SpecialPricingSQL + `
 WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND b.status='CHECKED_IN'
   AND b.arrival<=$3::date AND (b.departure>$3::date OR (b.flexible AND b.departure=$3::date))
   AND NOT EXISTS (SELECT 1 FROM folio_entries e WHERE e.tenant_id=$1 AND e.hotel_id=$2
     AND e.reference='NIGHT-'||b.id::text||'-'||$3::date::text)
 ORDER BY r.number`

// Close only a contiguous range before the first stay, arrival or ledger activity.
// Checked-in guests block the whole range even beyond scheduled departure.
const sqlEmptyWindow = `WITH bounds AS (
 SELECT h.business_date AS first_day,
   least((now() AT TIME ZONE t.timezone)::date, h.business_date+90,
    (SELECT min(greatest(h.business_date,b.arrival))
     FROM reservations b WHERE b.tenant_id=$1 AND b.hotel_id=$2
       AND (b.status IN ('CONFIRMED','CHECKED_IN') OR
            (b.status='CHECKED_OUT' AND b.departure>=h.business_date))),
    (SELECT min(e.business_date) FROM folio_entries e WHERE e.tenant_id=$1 AND e.hotel_id=$2
      AND e.business_date>=h.business_date)
   ) AS next_day
 FROM hotels h JOIN tenants t ON t.id=h.tenant_id WHERE h.tenant_id=$1 AND h.id=$2 AND h.active
)
SELECT first_day::text, next_day::text, greatest(0,next_day-first_day) FROM bounds`

const sqlCloseEmptyDays = `INSERT INTO night_audits(tenant_id,hotel_id,business_date,closed_by)
 SELECT $1,$2,$3::date+n,$5 FROM generate_series(0,($4::date-$3::date)-1) n`
