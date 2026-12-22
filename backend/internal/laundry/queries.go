package laundry

const serviceColumns = `id, code, name, unit, price::text AS price, active, version`

const sqlServices = `SELECT ` + serviceColumns + `
FROM laundry_services
WHERE tenant_id=$1 AND hotel_id=$2`

const sqlServiceBefore = `SELECT version, to_jsonb(service)
FROM (` + sqlServices + ` AND id=$3 FOR UPDATE) service`

const sqlServiceResult = `SELECT id::text, code, to_jsonb(service) FROM service`

const sqlCreateService = `WITH service AS (
  INSERT INTO laundry_services(tenant_id, hotel_id, code, name, unit, price)
  VALUES ($1, $2, $3, $4, $5, $6::text::numeric)
  ON CONFLICT (tenant_id, hotel_id, code) DO NOTHING
  RETURNING ` + serviceColumns + `
) ` + sqlServiceResult

const sqlUpdateService = `WITH service AS (
  UPDATE laundry_services
  SET name=$4, unit=$5, price=$6::text::numeric, version=version+1
  WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3
  RETURNING ` + serviceColumns + `
) ` + sqlServiceResult

const sqlSetServiceStatus = `WITH service AS (
  UPDATE laundry_services
  SET active=$4, version=version+1
  WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3
  RETURNING ` + serviceColumns + `
) ` + sqlServiceResult
