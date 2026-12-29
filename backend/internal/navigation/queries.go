package navigation

// SQL statements for this domain. Parameters are bound through pgx.
const MenuRowsSQL = menuFields + menuTail
const branchMenuSQL = menuFields + " AND NOT EXISTS (SELECT 1 FROM hotels h WHERE h.tenant_id=$1 AND h.id=$2 AND coalesce(to_jsonb(h)->'disabled_modules','[]'::jsonb) ? m.module_code)" + menuTail
const menuFields = `SELECT m.code,
  m.parent_code default_parent,m.icon default_icon,
  CASE WHEN m.code='ADMIN' THEN NULL WHEN tm.parent_overridden THEN tm.parent_code ELSE m.parent_code END parent_code,
  m.permission_code,
  m.module_code,
  CASE WHEN m.code='RATES' AND coalesce(tm.title,m.title)='Tariffs' THEN 'Special pricing' ELSE coalesce(tm.title,m.title) END title,
  m.route,
  coalesce(tm.icon,m.icon) icon,
  coalesce(tm.sort_order,m.sort_order) sort_order,
  coalesce(tm.visible,true) visible,
  CASE WHEN tm.parent_overridden THEN coalesce(tm.parent_code,'TOP_LEVEL') ELSE 'REGISTRY_DEFAULT' END parent_setting,
  coalesce(tm.icon,'') icon_override,
  coalesce(tm.translations,'{}'::jsonb) translations,
  coalesce(a.enabled,false)`
const menuTail = ` module_enabled,
  coalesce(a.entitled,false) module_entitled,
  md.ready module_ready
FROM menus m
JOIN modules md ON md.code=m.module_code
LEFT JOIN tenant_modules a ON a.module_code=m.module_code AND a.tenant_id=$1
LEFT JOIN tenant_menus tm ON tm.tenant_id=$1 AND tm.menu_code=m.code
-- Existing installations may still have the former staff shortcut.
WHERE m.route IS DISTINCT FROM '/staff'
ORDER BY sort_order,m.code`

const sqlGetContextSelect2 = `SELECT h.id::text hotel_id,h.name hotel,h.active hotel_active,h.business_date,(now() AT TIME ZONE t.timezone)::date hotel_today,t.timezone,h.tax_rate,t.name tenant,t.currency,t.country,
EXISTS(SELECT 1 FROM tenant_modules tm JOIN modules m ON m.code=tm.module_code
WHERE tm.tenant_id=h.tenant_id AND tm.module_code='HOUSEKEEPING' AND tm.enabled AND tm.entitled AND m.ready AND NOT (coalesce(to_jsonb(h)->'disabled_modules','[]'::jsonb) ? tm.module_code)) housekeeping_enabled
FROM hotels h JOIN tenants t ON t.id=h.tenant_id WHERE h.tenant_id=$1 AND h.id=$2`
