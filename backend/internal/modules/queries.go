package modules

// SQL statements for this domain. Parameters are bound through pgx.
const sqlPostModuleInsert = `INSERT INTO tenant_modules(tenant_id,module_code,enabled) SELECT $1,code,$3 FROM modules WHERE code=$2 AND ready AND NOT core ON CONFLICT(tenant_id,module_code) DO UPDATE SET enabled=excluded.enabled`
