package audit

import "hms.local/backend/internal/access"

// SQL statements for this domain. Parameters are bound through pgx.
const sqlGetAuditSelect = `SELECT a.id,u.name actor,a.action,a.target,a.hotel_id::text hotel_id,a.mode,
  a.detail,a.reason,a.result,a.request_id,a.created_at
FROM audit_logs a
JOIN users u ON u.id=a.user_id
WHERE a.tenant_id=$1 AND ($3::boolean OR a.hotel_id=NULLIF($2,'')::uuid)
 AND ($4::boolean OR ` + access.HotelStaffAuditSQL + `)
ORDER BY a.id DESC LIMIT 500`

const sqlWrite = `INSERT INTO audit_logs(tenant_id,user_id,action,target,hotel_id,mode,detail,reason,request_id)
VALUES($1,$2,$3,$4,NULLIF($5,'')::uuid,$6,$7::jsonb,$8,$9)`
