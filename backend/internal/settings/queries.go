package settings

// SQL statements for this domain. Parameters are bound through pgx.
const sqlGetSettingsSelect = `SELECT m.code,m.title,m.core,m.ready,coalesce(tm.enabled,false) enabled FROM modules m LEFT JOIN tenant_modules tm ON tm.module_code=m.code AND tm.tenant_id=$1 ORDER BY m.core DESC,m.title`

const sqlGetSettingsSelect2 = `SELECT m.code,m.parent_code,m.route,coalesce(tm.title,m.title) title,coalesce(tm.sort_order,m.sort_order) sort_order,coalesce(tm.visible,true) visible FROM menus m LEFT JOIN tenant_menus tm ON tm.menu_code=m.code AND tm.tenant_id=$1 ORDER BY m.parent_code NULLS FIRST,4`

const sqlGetSettingsSelect3 = `SELECT r.id,r.title,r.system_role,coalesce(jsonb_agg(rp.permission_code) FILTER(WHERE rp.permission_code IS NOT NULL),'[]') permissions FROM roles r LEFT JOIN role_permissions rp ON rp.role_id=r.id AND rp.tenant_id=r.tenant_id WHERE r.tenant_id=$1 GROUP BY r.id ORDER BY r.title`

const sqlGetSettingsSelect4 = `SELECT u.id,u.name,u.email FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.tenant_id=$1 AND m.active ORDER BY u.name`

const sqlGetSettingsSelect5 = `SELECT a.id,a.user_id,a.role_id,a.hotel_id,u.name member,r.title role,coalesce(h.name,'All hotels') hotel FROM assignments a JOIN users u ON u.id=a.user_id JOIN roles r ON r.id=a.role_id LEFT JOIN hotels h ON h.id=a.hotel_id WHERE a.tenant_id=$1 ORDER BY u.name,r.title`

const sqlGetSettingsSelect6 = `SELECT id,code,name,active,business_date,tax_rate FROM hotels WHERE tenant_id=$1 ORDER BY name`

const sqlGetSettingsSelect7 = `SELECT code,title,module_code FROM permissions ORDER BY module_code,title`
