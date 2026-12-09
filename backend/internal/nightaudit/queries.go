package nightaudit

// SQL statements for this domain. Parameters are bound through pgx.
const sqlGetNightAuditSelect = `SELECT business_date,closed_at FROM night_audits WHERE tenant_id=$1 AND hotel_id=$2 ORDER BY business_date DESC LIMIT 100`

const sqlPostNightAuditSelect = `SELECT h.business_date::text,(SELECT count(*) FROM reservations b WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND ((b.status='CONFIRMED' AND b.arrival<=h.business_date) OR (b.status='CHECKED_IN' AND b.departure<=h.business_date))) FROM hotels h WHERE h.tenant_id=$1 AND h.id=$2`

const sqlPostNightAuditInsert = `INSERT INTO night_audits(tenant_id,hotel_id,business_date,closed_by) VALUES($1,$2,$3::date,$4)`

const sqlPostNightAuditUpdate = `UPDATE hotels SET business_date=business_date+1 WHERE tenant_id=$1 AND id=$2`
