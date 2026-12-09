package access

// SQL statements for this domain. Parameters are bound through pgx.
const sqlResolveSelect = `SELECT EXISTS(SELECT 1 FROM memberships m JOIN tenants t ON t.id=m.tenant_id JOIN hotels h ON h.tenant_id=t.id WHERE m.tenant_id=$1 AND m.user_id=$2 AND m.active AND t.active AND h.id=$3 AND h.active AND EXISTS(SELECT 1 FROM assignments a WHERE a.tenant_id=m.tenant_id AND a.user_id=m.user_id AND (a.hotel_id IS NULL OR a.hotel_id=h.id)))`

const sqlResolveSelect2 = `SELECT DISTINCT p.code FROM assignments a JOIN role_permissions rp ON rp.tenant_id=a.tenant_id AND rp.role_id=a.role_id JOIN permissions p ON p.code=rp.permission_code JOIN tenant_modules tm ON tm.tenant_id=a.tenant_id AND tm.module_code=p.module_code JOIN modules m ON m.code=p.module_code WHERE a.tenant_id=$1 AND a.user_id=$2 AND (a.hotel_id IS NULL OR a.hotel_id=$3) AND tm.enabled AND m.ready AND (p.code NOT IN ('admin.manage','audit.view') OR a.hotel_id IS NULL)`
