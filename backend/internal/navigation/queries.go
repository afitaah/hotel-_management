package navigation

// SQL statements for this domain. Parameters are bound through pgx.
const sqlGetContextSelect = `SELECT m.code,m.parent_code,m.permission_code,m.module_code,coalesce(tm.title,m.title) title,m.route,m.icon,coalesce(tm.sort_order,m.sort_order) sort_order,coalesce(tm.visible,true) visible FROM menus m JOIN tenant_modules a ON a.module_code=m.module_code AND a.tenant_id=$1 JOIN modules md ON md.code=m.module_code LEFT JOIN tenant_menus tm ON tm.tenant_id=a.tenant_id AND tm.menu_code=m.code WHERE a.enabled AND md.ready ORDER BY 8,m.code`

const sqlGetContextSelect2 = `SELECT h.id::text hotel_id,h.name hotel,h.business_date,h.tax_rate,t.name tenant,t.currency,EXISTS(SELECT 1 FROM tenant_modules tm WHERE tm.tenant_id=h.tenant_id AND tm.module_code='HOUSEKEEPING' AND tm.enabled) housekeeping_enabled FROM hotels h JOIN tenants t ON t.id=h.tenant_id WHERE h.tenant_id=$1 AND h.id=$2`
