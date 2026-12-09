package rooms

// SQL statements for this domain. Parameters are bound through pgx.
const sqlGetRoomsSelect = `SELECT r.id,r.number,r.floor,r.housekeeping,r.active,r.type_id,rt.name type,rt.rate,CASE WHEN EXISTS(SELECT 1 FROM reservations b WHERE b.room_id=r.id AND b.status='CHECKED_IN') THEN 'OCCUPIED' WHEN EXISTS(SELECT 1 FROM reservations b JOIN hotels hh ON hh.id=b.hotel_id WHERE b.room_id=r.id AND b.status='CONFIRMED' AND b.arrival<=hh.business_date AND b.departure>hh.business_date) THEN 'RESERVED' ELSE 'VACANT' END occupancy FROM rooms r JOIN room_types rt ON rt.id=r.type_id WHERE r.tenant_id=$1 AND r.hotel_id=$2 ORDER BY r.number`

const sqlGetRoomTypesSelect = `SELECT id,name,rate,capacity FROM room_types WHERE tenant_id=$1 AND hotel_id=$2 ORDER BY name`

const sqlPostRoomTypesInsert = `INSERT INTO room_types(tenant_id,hotel_id,name,rate,capacity) VALUES($1,$2,$3,$4::numeric,$5::int)`

const sqlPostRoomsInsert = `INSERT INTO rooms(tenant_id,hotel_id,type_id,number,floor) VALUES($1,$2,$3,$4,$5)`

const sqlGetRatesSelect = `SELECT type_id,stay_date::text stay_date,rate
FROM rate_calendar
WHERE tenant_id=$1 AND hotel_id=$2
  AND stay_date >= (SELECT business_date FROM hotels WHERE id=$2)
  AND stay_date < (SELECT business_date FROM hotels WHERE id=$2) + 30
ORDER BY stay_date,type_id`

const sqlPostRatesUpsert = `INSERT INTO rate_calendar(tenant_id,hotel_id,type_id,stay_date,rate) VALUES($1,$2,$3,$4::date,$5::numeric)
ON CONFLICT(tenant_id,hotel_id,type_id,stay_date) DO UPDATE SET rate=EXCLUDED.rate`

const sqlGetAvailableRoomsSelect = `SELECT r.id,r.number,r.floor,r.housekeeping,r.active,r.type_id,rt.name type,rt.rate,
  coalesce((SELECT rc.rate FROM rate_calendar rc WHERE rc.tenant_id=r.tenant_id AND rc.hotel_id=r.hotel_id AND rc.type_id=r.type_id AND rc.stay_date=$3::date), rt.rate) as stay_rate
FROM rooms r
JOIN room_types rt ON rt.id=r.type_id
JOIN hotels h ON h.id=r.hotel_id
WHERE r.tenant_id=$1 AND r.hotel_id=$2 AND r.active
  AND $3::date >= h.business_date AND $4::date > $3::date
  AND NOT EXISTS (
    SELECT 1 FROM reservations b
    WHERE b.room_id=r.id AND b.status IN ('CONFIRMED','CHECKED_IN')
      AND b.arrival < $4::date AND $3::date < b.departure
  )
ORDER BY r.number`
