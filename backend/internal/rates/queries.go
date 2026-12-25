package rates

import "hms.local/backend/internal/database"

const sqlHotelContext = `SELECT h.code, greatest(h.business_date,(now() AT TIME ZONE t.timezone)::date)::text, t.currency, h.active
FROM hotels h JOIN tenants t ON t.id=h.tenant_id
WHERE h.tenant_id=$1 AND h.id=$2`

const sqlGetRatesSelect = `SELECT rc.type_id, rt.name type_name, rc.stay_date::text stay_date, rc.rate, rc.version
FROM rate_calendar rc
JOIN room_types rt ON rt.tenant_id=rc.tenant_id AND rt.hotel_id=rc.hotel_id AND rt.id=rc.type_id
JOIN tenants t ON t.id=rc.tenant_id
WHERE rc.tenant_id=$1 AND rc.hotel_id=$2 AND rc.retired_at IS NULL AND ` + database.SpecialPricingSQL + `
  AND rc.stay_date >= coalesce(nullif($3,'')::date, (now() AT TIME ZONE t.timezone)::date)
  AND rc.stay_date < coalesce(nullif($3,'')::date, (now() AT TIME ZONE t.timezone)::date) + $4::int
ORDER BY rc.stay_date, rt.name, rc.type_id`

const sqlActiveTypeByID = `SELECT id::text, name, rate::text
FROM room_types
WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3::uuid AND active`

const sqlActiveTypes = `SELECT id::text, name, rate::text
FROM room_types
WHERE tenant_id=$1 AND hotel_id=$2 AND active
ORDER BY name, id`

const sqlCalendarRates = `SELECT stay_date::text, rate::text, version, retired_at IS NULL
FROM rate_calendar
WHERE tenant_id=$1 AND hotel_id=$2 AND type_id=$3::uuid AND stay_date >= $4::date AND stay_date < $5::date`

const sqlUpsertRate = `INSERT INTO rate_calendar(tenant_id,hotel_id,type_id,stay_date,rate)
VALUES($1,$2,$3::uuid,$4::date,$5::numeric)
ON CONFLICT (tenant_id,hotel_id,type_id,stay_date)
DO UPDATE SET rate=EXCLUDED.rate, version=rate_calendar.version+1, retired_at=NULL`

const sqlRetireRate = `UPDATE rate_calendar
SET retired_at=now(), version=version+1
WHERE tenant_id=$1 AND hotel_id=$2 AND type_id=$3::uuid AND stay_date=$4::date
  AND retired_at IS NULL AND version=$5`

const sqlRateTypeByID = `SELECT id::text, name, rate::text
FROM room_types
WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3::uuid`

const sqlInsertHistory = `INSERT INTO rate_price_history(
  tenant_id,hotel_id,type_id,stay_date,old_rate,new_rate,reason,source,import_batch_id,actor_user_id
) VALUES (
  $1,$2,$3::uuid,$4::date,$5::numeric,$6::numeric,$7,$8,NULLIF($9,'')::uuid,$10::uuid
)`

const sqlGetHistory = `SELECT h.id, h.type_id, rt.name type_name, h.stay_date::text stay_date,
  h.old_rate::text old_rate, h.new_rate::text new_rate, h.reason, h.source,
  h.import_batch_id, h.actor_user_id, u.name actor_name, h.created_at
FROM rate_price_history h
JOIN room_types rt ON rt.tenant_id=h.tenant_id AND rt.hotel_id=h.hotel_id AND rt.id=h.type_id
JOIN users u ON u.id=h.actor_user_id
WHERE h.tenant_id=$1 AND h.hotel_id=$2
ORDER BY h.created_at DESC, h.stay_date
LIMIT 200`

const sqlGetImports = `SELECT b.id, b.filename, b.content_hash, b.status, b.reason,
  b.row_count, b.create_count, b.update_count, b.unchanged_count, b.error_count,
  b.created_at, b.committed_at, b.actor_user_id, a.name prepared_by, u.name committed_by
FROM rate_import_batches b
JOIN users a ON a.id=b.actor_user_id
LEFT JOIN users u ON u.id=b.committed_by
WHERE b.tenant_id=$1 AND b.hotel_id=$2
ORDER BY b.created_at DESC
LIMIT 50`

const sqlInsertBatch = `INSERT INTO rate_import_batches(
  tenant_id,hotel_id,filename,content_hash,status,reason,
  row_count,create_count,update_count,unchanged_count,error_count,
  preview_json,error_json,actor_user_id
) VALUES (
  $1,$2,$3,$4,'preview',$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13::uuid
) RETURNING id::text`

const sqlLoadBatch = `SELECT content_hash, status, filename, create_count, update_count, error_count, preview_json::text, actor_user_id::text
FROM rate_import_batches
WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3::uuid
FOR UPDATE`

const sqlCommitBatch = `UPDATE rate_import_batches
SET status='committed', reason=$4, committed_at=now(), committed_by=$5::uuid
WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3::uuid AND status='preview'`

const sqlFindCommittedHash = `SELECT EXISTS (
  SELECT 1 FROM rate_import_batches
  WHERE tenant_id=$1 AND hotel_id=$2 AND content_hash=$3 AND status='committed'
)`

const sqlImportErrors = `SELECT error_json::text FROM rate_import_batches
WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3::uuid`
