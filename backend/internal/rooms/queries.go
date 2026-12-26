package rooms

import "hms.local/backend/internal/database"

// SQL statements for this domain. Parameters are bound through pgx.
const sqlGetRoomsSelect = `SELECT r.id,r.number,r.floor,r.housekeeping,r.active,rt.active type_active,r.type_id,rt.name type,rt.rate,d0.today calendar_start,(d0.today+14) calendar_end,
  ARRAY(SELECT d::date FROM generate_series(d0.today::timestamp,d0.today::timestamp + interval '13 days',interval '1 day') d
    WHERE EXISTS (SELECT 1 FROM reservations b WHERE b.room_id=r.id AND b.status='CONFIRMED'
      AND b.arrival<=d::date AND d::date<b.departure)) reserved_dates,
  CASE WHEN EXISTS(SELECT 1 FROM reservations b WHERE b.room_id=r.id AND b.status='CHECKED_IN') THEN 'OCCUPIED' WHEN EXISTS(SELECT 1 FROM reservations b WHERE b.room_id=r.id AND b.status='CONFIRMED' AND b.arrival<=d0.today AND b.departure>d0.today) THEN 'RESERVED' ELSE 'VACANT' END occupancy FROM rooms r JOIN room_types rt ON rt.id=r.type_id JOIN tenants t ON t.id=r.tenant_id CROSS JOIN LATERAL (SELECT (now() AT TIME ZONE t.timezone)::date AS today) d0 WHERE r.tenant_id=$1 AND r.hotel_id=$2 ORDER BY r.number`

const sqlGetRoomTypesSelect = `SELECT id,name,rate,capacity,active,type_code FROM room_types WHERE tenant_id=$1 AND hotel_id=$2 ORDER BY name`

const sqlPostRoomTypesInsert = `INSERT INTO room_types(tenant_id,hotel_id,name,rate,capacity,type_code) VALUES($1,$2,$3,$4::numeric,$5::int,NULLIF($6,''))`

const sqlPostRoomTypesUpdate = `UPDATE room_types SET name=COALESCE(NULLIF($4,''),name), rate=COALESCE($5::numeric,rate), capacity=COALESCE($6::int,capacity),
 type_code=COALESCE(type_code,NULLIF($7,''))
 WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3::uuid AND (type_code IS NULL OR $7='' OR type_code=$7)`

const sqlPostRoomTypesActive = `UPDATE room_types SET active=$4 WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3::uuid`

const sqlRoomTypeHasActiveRooms = `SELECT EXISTS(
  SELECT 1 FROM rooms r WHERE r.tenant_id=$1 AND r.hotel_id=$2 AND r.type_id=$3::uuid AND r.active
)`

const sqlPostRoomsInsert = `INSERT INTO rooms(tenant_id,hotel_id,type_id,number,floor)
SELECT $1,$2,rt.id,$4,$5 FROM room_types rt
WHERE rt.tenant_id=$1 AND rt.hotel_id=$2 AND rt.id=$3::uuid AND rt.active`

const sqlPostRoomsUpdate = `UPDATE rooms r
SET type_id=COALESCE(NULLIF($4,'')::uuid,r.type_id),
    number=COALESCE(NULLIF($5,''),r.number),
    floor=COALESCE($6,r.floor)
WHERE r.tenant_id=$1 AND r.hotel_id=$2 AND r.id=$3::uuid
  AND (
    NULLIF($4,'') IS NULL
    OR EXISTS (
      SELECT 1 FROM room_types rt
      WHERE rt.tenant_id=$1 AND rt.hotel_id=$2 AND rt.id=$4::uuid AND rt.active
    )
  )`

const sqlRoomBefore = `SELECT r.number, r.floor, r.active, r.type_id::text, rt.name, rt.active
FROM rooms r JOIN room_types rt ON rt.id=r.type_id
WHERE r.tenant_id=$1 AND r.hotel_id=$2 AND r.id=$3::uuid`

const sqlRoomTypeActive = `SELECT EXISTS(
  SELECT 1 FROM room_types rt
  WHERE rt.tenant_id=$1 AND rt.hotel_id=$2 AND rt.id=$3::uuid AND rt.active
)`

const sqlPostRoomsActive = `UPDATE rooms SET active=$4 WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3::uuid`

const sqlRoomTypeActiveForRoom = `SELECT EXISTS(
  SELECT 1 FROM rooms r
  JOIN room_types rt ON rt.id=r.type_id AND rt.tenant_id=r.tenant_id AND rt.hotel_id=r.hotel_id
  WHERE r.tenant_id=$1 AND r.hotel_id=$2 AND r.id=$3::uuid AND rt.active
)`

const sqlRoomHasActiveStay = `SELECT EXISTS(
  SELECT 1 FROM reservations r WHERE r.tenant_id=$1 AND r.hotel_id=$2 AND r.room_id=$3::uuid AND r.status='CHECKED_IN'
)`

const sqlRoomHasFutureBookings = `SELECT EXISTS(
  SELECT 1 FROM reservations r
  JOIN hotels h ON h.id=r.hotel_id AND h.tenant_id=r.tenant_id
  WHERE r.tenant_id=$1 AND r.hotel_id=$2 AND r.room_id=$3::uuid
    AND r.status='CONFIRMED' AND r.departure > h.business_date
)`

const sqlGetAvailableRoomsSelect = `SELECT r.id,r.number,r.floor,r.housekeeping,r.active,r.type_id,rt.name type,rt.rate,rt.capacity,
  rt.rate*($4::date-$3::date) + coalesce((SELECT sum(rc.rate-rt.rate) FROM rate_calendar rc
    WHERE rc.type_id=r.type_id AND rc.tenant_id=r.tenant_id AND rc.hotel_id=r.hotel_id
    AND rc.stay_date >= $3::date AND rc.stay_date < $4::date AND rc.retired_at IS NULL AND ` + database.SpecialPricingSQL + `),0) stay_total,
  coalesce((SELECT rc.rate FROM rate_calendar rc WHERE rc.tenant_id=r.tenant_id AND rc.hotel_id=r.hotel_id AND rc.type_id=r.type_id AND rc.stay_date=$3::date AND rc.retired_at IS NULL AND ` + database.SpecialPricingSQL + `), rt.rate) as stay_rate
FROM rooms r
JOIN room_types rt ON rt.id=r.type_id
JOIN hotels h ON h.id=r.hotel_id
WHERE r.tenant_id=$1 AND r.hotel_id=$2 AND r.active AND rt.active AND h.active
  AND $3::date >= h.business_date AND $4::date > $3::date
  AND NOT EXISTS (
    SELECT 1 FROM reservations b
    WHERE b.room_id=r.id AND (b.status='CHECKED_IN' OR (b.status='CONFIRMED'
      AND b.arrival < $4::date AND $3::date < b.departure))
  )
ORDER BY r.number`
