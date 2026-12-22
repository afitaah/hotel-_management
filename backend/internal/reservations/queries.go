package reservations

// SQL statements for this domain. Parameters are bound through pgx.
const sqlGetReservationsSelect = `SELECT b.id,b.reference,b.arrival,b.departure,b.nightly_rate,b.status,g.name guest,r.number room,f.id folio_id FROM reservations b JOIN guests g ON g.id=b.guest_id JOIN rooms r ON r.id=b.room_id LEFT JOIN folios f ON f.reservation_id=b.id WHERE b.tenant_id=$1 AND b.hotel_id=$2 ORDER BY b.arrival DESC,b.created_at DESC LIMIT 500`

const sqlPostReservationsInsert = `INSERT INTO reservations(tenant_id,hotel_id,room_id,guest_id,arrival,departure,nightly_rate)
SELECT $1,$2,r.id,$4,$5::date,$6::date,
  coalesce(
    nullif($7::numeric,0),
    (SELECT rc.rate FROM rate_calendar rc WHERE rc.tenant_id=$1 AND rc.hotel_id=$2 AND rc.type_id=r.type_id AND rc.stay_date=$5::date AND rc.retired_at IS NULL),
    rt.rate
  )
FROM rooms r
JOIN room_types rt ON rt.id=r.type_id
JOIN hotels h ON h.id=r.hotel_id
WHERE r.tenant_id=$1 AND r.hotel_id=$2 AND r.id=$3 AND r.active AND rt.active AND h.active
  AND $5::date>=h.business_date
RETURNING id::text, reference`

const sqlPostReservationsInsert2 = `INSERT INTO folios(tenant_id,hotel_id,reservation_id) VALUES($1,$2,$3)`

// Snapshot each stay night from calendar/type rate, or a permitted flat override ($4).
const sqlPostReservationNightRates = `INSERT INTO reservation_night_rates(tenant_id,hotel_id,reservation_id,stay_date,rate)
SELECT $1,$2,$3::uuid,d::date,
  CASE WHEN $4::numeric > 0 THEN $4::numeric
  ELSE coalesce(
    (SELECT rc.rate FROM rate_calendar rc
      JOIN rooms r ON r.id=$5 AND r.tenant_id=$1 AND r.hotel_id=$2
      WHERE rc.tenant_id=$1 AND rc.hotel_id=$2 AND rc.type_id=r.type_id AND rc.stay_date=d::date AND rc.retired_at IS NULL),
    (SELECT rt.rate FROM rooms r JOIN room_types rt ON rt.id=r.type_id
      WHERE r.tenant_id=$1 AND r.hotel_id=$2 AND r.id=$5)
  ) END
FROM generate_series($6::date, ($7::date - 1), interval '1 day') d`

const sqlPostCancelUpdate = `UPDATE reservations b SET status=$4 WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND b.id=$3 AND b.status='CONFIRMED' AND (SELECT coalesce(sum(CASE WHEN e.kind='CHARGE' THEN e.amount ELSE -e.amount END),0) FROM folios f JOIN folio_entries e ON e.folio_id=f.id WHERE f.reservation_id=b.id)=0 AND ($4='CANCELLED' OR b.arrival<=(SELECT business_date FROM hotels WHERE id=$2))`

const sqlPostCancelUpdate2 = `UPDATE folios SET closed=true WHERE tenant_id=$1 AND hotel_id=$2 AND reservation_id=$3`

const sqlPostCheckInUpdate = `UPDATE reservations b SET status='CHECKED_IN' FROM rooms r,hotels h WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND b.id=$3 AND b.status='CONFIRMED' AND r.id=b.room_id AND r.active AND r.housekeeping='CLEAN' AND h.id=b.hotel_id AND h.active AND b.arrival=h.business_date RETURNING b.id::text`

const sqlPostCheckOutSelect = `SELECT coalesce(sum(CASE WHEN e.kind='CHARGE' THEN e.amount ELSE -e.amount END),0)=0,b.room_id::text FROM reservations b JOIN folios f ON f.reservation_id=b.id LEFT JOIN folio_entries e ON e.folio_id=f.id WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND b.id=$3 AND b.status='CHECKED_IN' GROUP BY b.room_id`

const sqlPostCheckOutUpdate = `UPDATE reservations SET status='CHECKED_OUT' WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3`

const sqlPostCheckOutUpdate2 = `UPDATE folios SET closed=true WHERE tenant_id=$1 AND hotel_id=$2 AND reservation_id=$3`

const sqlPostCheckOutUpdate3 = `UPDATE rooms SET housekeeping='DIRTY' WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3`

const sqlPostCheckOutInsert = `INSERT INTO housekeeping_tasks(tenant_id,hotel_id,room_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`
