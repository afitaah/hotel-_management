package hotels

// SQL statements for this domain. Parameters are bound through pgx.
const sqlPostHotelInsert = `INSERT INTO hotels(tenant_id,code,name,business_date) SELECT id,$2,$3,(now() AT TIME ZONE timezone)::date FROM tenants WHERE id=$1`

const sqlPostHotelTax = `UPDATE hotels SET tax_rate=$3::numeric WHERE tenant_id=$1 AND id=$2`
