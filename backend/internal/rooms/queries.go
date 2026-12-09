package rooms

// SQL statements for this domain. Parameters are bound through pgx.
const sqlGetRoomsSelect = `SELECT r.id,r.number,r.floor,r.housekeeping,r.active,rt.name type,rt.rate,CASE WHEN EXISTS(SELECT 1 FROM reservations b WHERE b.room_id=r.id AND b.status='CHECKED_IN') THEN 'OCCUPIED' WHEN EXISTS(SELECT 1 FROM reservations b JOIN hotels hh ON hh.id=b.hotel_id WHERE b.room_id=r.id AND b.status='CONFIRMED' AND b.arrival<=hh.business_date AND b.departure>hh.business_date) THEN 'RESERVED' ELSE 'VACANT' END occupancy FROM rooms r JOIN room_types rt ON rt.id=r.type_id WHERE r.tenant_id=$1 AND r.hotel_id=$2 ORDER BY r.number`

const sqlGetRoomTypesSelect = `SELECT id,name,rate,capacity FROM room_types WHERE tenant_id=$1 AND hotel_id=$2 ORDER BY name`

const sqlPostRoomTypesInsert = `INSERT INTO room_types(tenant_id,hotel_id,name,rate,capacity) VALUES($1,$2,$3,$4::numeric,$5::int)`

const sqlPostRoomsInsert = `INSERT INTO rooms(tenant_id,hotel_id,type_id,number,floor) VALUES($1,$2,$3,$4,$5)`
