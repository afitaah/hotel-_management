package hotels

// SQL statements for this domain. Parameters are bound through pgx.
const sqlPostHotelInsert = `INSERT INTO hotels(tenant_id,code,name,business_date) SELECT id,$2,$3,(now() AT TIME ZONE timezone)::date FROM tenants WHERE id=$1`
