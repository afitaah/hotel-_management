package guests

// SQL statements for this domain. Parameters are bound through pgx.

// Tenant-wide guest directory (requires business-wide guests.view).
const sqlGetGuestsSelectWide = `SELECT id,name,phone,email,nationality,id_type,id_number,hotel_id
FROM guests WHERE tenant_id=$1
ORDER BY created_at DESC,id LIMIT 500 OFFSET $2`

const guestAtHotel = `(g.hotel_id=$2::uuid OR EXISTS (
  SELECT 1 FROM reservations r
  WHERE r.tenant_id=g.tenant_id AND r.guest_id=g.id AND r.hotel_id=$2::uuid
))`

// Hotel-scoped directory: home hotel or any stay/reservation at this hotel.
const sqlGetGuestsSelectHotel = `SELECT g.id,g.name,g.phone,g.email,g.nationality,g.id_type,g.id_number,g.hotel_id
FROM guests g
WHERE g.tenant_id=$1 AND ` + guestAtHotel + `
ORDER BY g.created_at DESC,g.id LIMIT 500 OFFSET $3`

const sqlGuestAvailableForReservation = `SELECT EXISTS (
  SELECT 1 FROM guests g
  WHERE g.tenant_id=$1 AND g.id=$3::uuid AND ($4::boolean OR ` + guestAtHotel + `)
)`

const sqlPostGuestsInsert = `INSERT INTO guests(tenant_id,hotel_id,name,phone,email,nationality,id_type,id_number)
VALUES($1,$2::uuid,$3,$4,$5,$6,$7,$8) RETURNING id::text`

const sqlGuestHomeHotel = `SELECT coalesce(hotel_id::text,''), name, phone, email, nationality, id_type, id_number
FROM guests WHERE tenant_id=$1 AND id=$2::uuid`

// $3 is the home hotel id, or ” for legacy guests with a blank home hotel.
const sqlPostGuestsUpdate = `UPDATE guests SET name=$4,phone=$5,email=$6,nationality=$7,id_type=$8,id_number=$9
WHERE tenant_id=$1 AND id=$2::uuid
  AND hotel_id IS NOT DISTINCT FROM NULLIF($3,'')::uuid`

const sqlGuestDuplicate = `
SELECT CASE
  WHEN $3 <> '' AND EXISTS(
    SELECT 1 FROM guests g
    WHERE g.tenant_id=$1 AND lower(g.id_number)=lower($3) AND ($2='' OR g.id::text<>$2)
  ) THEN 'id_number'
  WHEN $4 <> '' AND EXISTS(
    SELECT 1 FROM guests g
    WHERE g.tenant_id=$1 AND g.phone=$4 AND ($2='' OR g.id::text<>$2)
      AND (
        $5::boolean
        OR g.hotel_id=$6::uuid
        OR EXISTS (
          SELECT 1 FROM reservations r
          WHERE r.tenant_id=g.tenant_id AND r.guest_id=g.id AND r.hotel_id=$6::uuid
        )
      )
  ) THEN 'phone'
  ELSE ''
END`
