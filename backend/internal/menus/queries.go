package menus

// SQL statements for this domain. Parameters are bound through pgx.

const sqlMenuMeta = `SELECT coalesce(m.route,''),
  coalesce(CASE WHEN tm.parent_overridden THEN tm.parent_code ELSE m.parent_code END,'')
FROM menus m
LEFT JOIN tenant_menus tm ON tm.tenant_id=$1 AND tm.menu_code=m.code
WHERE m.code=$2 AND m.route IS DISTINCT FROM '/staff'`

const sqlMenuIconExists = `SELECT EXISTS(SELECT 1 FROM menus WHERE icon=$1)`

const sqlMenuSnapshot = `SELECT m.code, coalesce(tm.title,m.title) title,
  coalesce(tm.sort_order,m.sort_order) sort_order, coalesce(tm.visible,true) visible,
  CASE WHEN tm.parent_overridden THEN tm.parent_code ELSE m.parent_code END parent_code,
  coalesce(tm.icon,m.icon) icon, coalesce(tm.translations,'{}'::jsonb) translations
FROM menus m
LEFT JOIN tenant_menus tm ON tm.tenant_id=$1 AND tm.menu_code=m.code
WHERE m.code=$2`

const sqlPostMenuInsert = `INSERT INTO tenant_menus(tenant_id,menu_code,title,sort_order,visible,parent_code,parent_overridden,icon,translations)
VALUES($1,$2,$3,$4::int,$5,nullif($6,''),coalesce($7::boolean,false),nullif($8::text,''),coalesce($9::jsonb,'{}'::jsonb))
ON CONFLICT(tenant_id,menu_code) DO UPDATE SET
  title=excluded.title,
  sort_order=excluded.sort_order,
  visible=excluded.visible,
  parent_code=CASE WHEN $7::boolean IS NULL THEN tenant_menus.parent_code ELSE excluded.parent_code END,
  parent_overridden=coalesce($7::boolean,tenant_menus.parent_overridden),
  icon=CASE WHEN $8::text IS NULL THEN tenant_menus.icon ELSE excluded.icon END,
  translations=coalesce($9::jsonb,tenant_menus.translations)`
