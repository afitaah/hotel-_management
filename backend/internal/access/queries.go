package access

// SQL statements for this domain. Parameters are bound through pgx.
const sqlMemberCanEnterHotel = `SELECT EXISTS (
  SELECT 1 FROM memberships m
  JOIN users u ON u.id=m.user_id AND u.active
  JOIN tenants t ON t.id=m.tenant_id AND t.active AND (u.platform_country IS NULL OR u.platform_country=t.country)
  JOIN hotels h ON h.tenant_id=t.id AND h.active
  WHERE m.tenant_id=$1 AND m.user_id=$2 AND m.active AND h.id=$3
    AND EXISTS (
      SELECT 1 FROM assignments a WHERE a.tenant_id=m.tenant_id AND a.user_id=m.user_id
        AND (a.hotel_id IS NULL OR a.hotel_id=h.id)
    )
)`

// Permission sources with assignment/grant hotel scope (NULL hotel_id = business-wide).
const sqlResolvePermScopes = `SELECT p.code, a.hotel_id::text
FROM assignments a
JOIN role_permissions rp ON rp.tenant_id=a.tenant_id AND rp.role_id=a.role_id
JOIN permissions p ON p.code=rp.permission_code
JOIN tenant_modules tm ON tm.tenant_id=a.tenant_id AND tm.module_code=p.module_code
JOIN modules m ON m.code=p.module_code
WHERE a.tenant_id=$1 AND a.user_id=$2
  AND tm.enabled AND tm.entitled AND m.ready AND p.code <> 'hotels.create'
  AND NOT EXISTS (SELECT 1 FROM hotels h WHERE h.tenant_id=$1 AND h.id=$3 AND coalesce(to_jsonb(h)->'disabled_modules','[]'::jsonb) ? (CASE WHEN p.code LIKE 'rates.%' THEN 'SPECIAL_PRICING' ELSE p.module_code END))
  AND (p.code NOT IN ('admin.manage','audit.view') OR a.hotel_id IS NULL)`

const sqlResolveGrantScopes = `SELECT p.code, g.hotel_id::text
FROM user_permission_grants g
JOIN permissions p ON p.code=g.permission_code
JOIN tenant_modules tm ON tm.tenant_id=g.tenant_id AND tm.module_code=p.module_code
JOIN modules m ON m.code=p.module_code
WHERE g.tenant_id=$1 AND g.user_id=$2 AND g.revoked_at IS NULL
  AND tm.enabled AND tm.entitled AND m.ready AND p.code <> 'hotels.create'
  AND NOT EXISTS (SELECT 1 FROM hotels h WHERE h.tenant_id=$1 AND h.id=$3 AND coalesce(to_jsonb(h)->'disabled_modules','[]'::jsonb) ? (CASE WHEN p.code LIKE 'rates.%' THEN 'SPECIAL_PRICING' ELSE p.module_code END))
  AND (p.code NOT IN ('admin.manage','audit.view') OR g.hotel_id IS NULL)`

// Active permission codes for a tenant under readiness + entitlement + activation policy.
const sqlTenantActivePermissionCodes = `SELECT p.code
FROM permissions p
JOIN modules m ON m.code=p.module_code
JOIN tenant_modules tm ON tm.module_code=p.module_code AND tm.tenant_id=$1::uuid
WHERE tm.enabled AND tm.entitled AND m.ready AND p.code <> 'hotels.create'
  AND NOT EXISTS (SELECT 1 FROM hotels h WHERE h.tenant_id=$1 AND h.id=$2 AND coalesce(to_jsonb(h)->'disabled_modules','[]'::jsonb) ? (CASE WHEN p.code LIKE 'rates.%' THEN 'SPECIAL_PRICING' ELSE p.module_code END))`

// PermissionChoices includes service availability without changing existing grants.
const PermissionChoices = `SELECT p.code,p.title,p.module_code,
 coalesce(tm.enabled AND tm.entitled AND m.ready,false)
 AND NOT (coalesce(to_jsonb(h)->'disabled_modules','[]'::jsonb) ? m.code)
 AND NOT (p.code LIKE 'rates.%' AND coalesce(to_jsonb(h)->'disabled_modules','[]'::jsonb) ? 'SPECIAL_PRICING') AS available
 FROM permissions p JOIN modules m ON m.code=p.module_code
 JOIN hotels h ON h.tenant_id=$1 AND h.id=$2
 LEFT JOIN tenant_modules tm ON tm.tenant_id=h.tenant_id AND tm.module_code=m.code
 WHERE p.code NOT IN ('hotels.create','roles.update','roles.create','roles.assign','roles.revoke','roles.view','members.create','members.update','members.deactivate','members.view','menus.view','menus.manage','modules.view','modules.manage') AND ($4::boolean OR p.code NOT IN ('expenses.edit','expenses.rename','reports.financial.view','reports.financial.export')) AND ($3::text[] IS NULL OR p.code=ANY($3::text[])) ORDER BY p.module_code,p.title`

// A change token for the complete role audience, including assignments
// the reviewer cannot enumerate. Never return those assignment IDs.
const AssignmentRevisionSQL = `(SELECT md5(coalesce(string_agg(
  a.id::text || ':' || a.user_id::text || ':' || coalesce(a.hotel_id::text,'all'), ',' ORDER BY a.id),''))
  FROM assignments a WHERE a.tenant_id=r.tenant_id AND a.role_id=r.id)`
