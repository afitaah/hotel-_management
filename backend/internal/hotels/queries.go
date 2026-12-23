package hotels

// SQL statements for this domain. Parameters are bound through pgx.
const sqlPostHotelInsert = `INSERT INTO hotels(tenant_id,code,name,tax_rate,business_date) SELECT id,$2,$3,$4::numeric,(now() AT TIME ZONE timezone)::date FROM tenants WHERE id=$1 RETURNING id::text`

const sqlPostHotelTax = `UPDATE hotels SET tax_rate=$3::numeric WHERE tenant_id=$1 AND id=$2`

const sqlPostHotelUpdate = `UPDATE hotels SET name=$3 WHERE tenant_id=$1 AND id=$2 AND $3<>''`

const sqlPostHotelActive = `UPDATE hotels SET active=$3 WHERE tenant_id=$1 AND id=$2`

const sqlHotelBefore = `SELECT name, tax_rate::text, active FROM hotels WHERE tenant_id=$1 AND id=$2::uuid`

const sqlHotelHasActiveStays = `SELECT EXISTS(
  SELECT 1 FROM reservations r
  WHERE r.tenant_id=$1 AND r.hotel_id=$2::uuid AND r.status='CHECKED_IN'
)`

const sqlHotelHasFutureBookings = `SELECT EXISTS(
  SELECT 1 FROM reservations r
  JOIN hotels h ON h.id=r.hotel_id AND h.tenant_id=r.tenant_id
  WHERE r.tenant_id=$1 AND r.hotel_id=$2::uuid
    AND r.status='CONFIRMED' AND r.departure > h.business_date
)`

const sqlOtherActiveHotels = `SELECT count(*)::int
FROM hotels h
WHERE h.tenant_id=$1 AND h.active AND h.id<>$2::uuid`
