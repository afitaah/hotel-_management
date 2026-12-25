package settings

// SQL statements for this domain. Parameters are bound through pgx.
const sqlGetSettingsSelect = `SELECT m.code,m.title,m.core,m.ready,
  to_jsonb(h) ? 'disabled_modules' branch_supported,
  coalesce(to_jsonb(h)->'disabled_modules','[]'::jsonb) ? m.code branch_off,
  coalesce(to_jsonb(h)->'disabled_modules','[]'::jsonb) ? 'SPECIAL_PRICING' pricing_off,
  coalesce(tm.entitled,false) entitled,
  coalesce(tm.enabled,false) enabled,
  coalesce((SELECT jsonb_agg(d.depends_on ORDER BY d.depends_on) FROM module_dependencies d WHERE d.module_code=m.code),'[]'::jsonb) dependencies
FROM modules m
JOIN hotels h ON h.tenant_id=$1 AND h.id=$2
LEFT JOIN tenant_modules tm ON tm.module_code=m.code AND tm.tenant_id=$1
ORDER BY m.core DESC,m.title`

const sqlMenuIcons = `SELECT DISTINCT icon FROM menus WHERE icon<>'' ORDER BY icon`

const sqlGetSettingsSelect3 = `SELECT r.id,r.title,r.system_role,r.code,r.template_code,
 EXISTS(SELECT 1 FROM assignments a WHERE a.tenant_id=r.tenant_id AND a.role_id=r.id AND a.hotel_id IS DISTINCT FROM $2::uuid) AS shared,
 coalesce(jsonb_agg(rp.permission_code) FILTER(WHERE rp.permission_code <> 'hotels.create'),'[]') permissions
 FROM roles r LEFT JOIN role_permissions rp ON rp.role_id=r.id AND rp.tenant_id=r.tenant_id
 WHERE r.tenant_id=$1 GROUP BY r.id ORDER BY r.title`

const sqlGetSettingsSelect4 = `SELECT u.id,coalesce(nullif(m.display_name,''),u.name) name,u.email,m.active,u.active AS account_active,
  $2::boolean AND (m.active OR $3::boolean OR NOT EXISTS (
    SELECT 1 FROM assignments a
    JOIN roles r ON r.tenant_id=a.tenant_id AND r.id=a.role_id
    WHERE a.tenant_id=m.tenant_id AND a.user_id=m.user_id AND r.system_role
      AND (r.code='HOTEL_OWNER' OR r.template_code='HOTEL_OWNER')
  )) can_change_status
FROM memberships m JOIN users u ON u.id=m.user_id
WHERE m.tenant_id=$1
ORDER BY m.active DESC, coalesce(nullif(m.display_name,''),u.name)`

const sqlGetSettingsSelect5 = `SELECT a.id,a.user_id,a.role_id,a.hotel_id,coalesce(nullif(m.display_name,''),u.name) member,r.title role,r.system_role,r.code,r.template_code,coalesce(h.name,'All hotels') hotel
FROM assignments a
JOIN users u ON u.id=a.user_id
JOIN memberships m ON m.tenant_id=a.tenant_id AND m.user_id=a.user_id
JOIN roles r ON r.id=a.role_id
LEFT JOIN hotels h ON h.id=a.hotel_id
WHERE a.tenant_id=$1
ORDER BY member,r.title`

const sqlGetSettingsSelect5Hotel = `SELECT a.id,a.user_id,a.role_id,a.hotel_id,coalesce(nullif(m.display_name,''),u.name) member,r.title role,r.system_role,r.code,r.template_code,coalesce(h.name,'All hotels') hotel
FROM assignments a
JOIN users u ON u.id=a.user_id
JOIN memberships m ON m.tenant_id=a.tenant_id AND m.user_id=a.user_id
JOIN roles r ON r.id=a.role_id
LEFT JOIN hotels h ON h.id=a.hotel_id
WHERE a.tenant_id=$1 AND (a.hotel_id=$2 OR a.hotel_id IS NULL)
ORDER BY member,r.title`

const sqlGetSettingsSelect6 = `SELECT id,code,name,active,business_date,tax_rate FROM hotels WHERE tenant_id=$1 ORDER BY name`

const sqlGetSettingsSelect6Hotel = `SELECT id,code,name,active,business_date,tax_rate FROM hotels WHERE tenant_id=$1 AND id=$2 ORDER BY name`

const sqlGetSettingsSelect7 = `SELECT code,title,module_code FROM permissions WHERE code <> 'hotels.create' ORDER BY module_code,title`
