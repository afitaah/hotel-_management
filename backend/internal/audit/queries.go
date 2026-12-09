package audit

// SQL statements for this domain. Parameters are bound through pgx.
const sqlGetAuditSelect = `SELECT a.id,u.name actor,a.action,a.target,a.created_at FROM audit_logs a JOIN users u ON u.id=a.user_id WHERE a.tenant_id=$1 ORDER BY a.id DESC LIMIT 500`
