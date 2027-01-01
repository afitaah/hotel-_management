package grants

const sqlMemberLookup = `SELECT u.id::text,coalesce(nullif(m.display_name,''),u.name),u.email,m.active AND u.active
FROM memberships m JOIN users u ON u.id=m.user_id
WHERE m.tenant_id=$1 AND m.user_id=$2::uuid`

const sqlAssignmentsForUser = `SELECT a.id::text,a.role_id::text,a.hotel_id::text,r.title role,r.system_role,r.code,r.template_code,
  coalesce(h.name,'All hotels') hotel
FROM assignments a
JOIN roles r ON r.id=a.role_id AND r.tenant_id=a.tenant_id
LEFT JOIN hotels h ON h.id=a.hotel_id AND h.tenant_id=a.tenant_id
WHERE a.tenant_id=$1 AND a.user_id=$2::uuid
  AND ($3::uuid IS NULL OR a.hotel_id IS NULL OR a.hotel_id=$3::uuid)
ORDER BY r.title, hotel`

const sqlGrantsForUser = `SELECT g.id::text,g.permission_code,g.hotel_id::text,g.reason,g.version,g.created_at,
  coalesce(h.name,'All hotels') hotel, gb.name granted_by
FROM user_permission_grants g
LEFT JOIN hotels h ON h.id=g.hotel_id AND h.tenant_id=g.tenant_id
JOIN users gb ON gb.id=g.granted_by
WHERE g.tenant_id=$1 AND g.user_id=$2::uuid AND g.revoked_at IS NULL
  AND (g.hotel_id IS NULL OR g.hotel_id=$3::uuid)
ORDER BY g.permission_code, hotel`

const sqlInheritedSources = `SELECT DISTINCT rp.permission_code, r.id role_id, r.title role, coalesce(h.name,'All hotels') hotel,
  CASE WHEN a.hotel_id IS NULL THEN true ELSE false END tenant_wide
FROM assignments a
JOIN roles r ON r.id=a.role_id AND r.tenant_id=a.tenant_id
JOIN role_permissions rp ON rp.tenant_id=a.tenant_id AND rp.role_id=a.role_id
LEFT JOIN hotels h ON h.id=a.hotel_id AND h.tenant_id=a.tenant_id
WHERE a.tenant_id=$1 AND a.user_id=$2::uuid
  AND ($3::uuid IS NULL OR a.hotel_id IS NULL OR a.hotel_id=$3::uuid)
  AND rp.permission_code <> 'hotels.create' AND (rp.permission_code NOT IN ('admin.manage','audit.view') OR a.hotel_id IS NULL)
ORDER BY rp.permission_code, role`

const sqlPermissionAvailable = `SELECT EXISTS(
  SELECT 1 FROM permissions p
  JOIN modules m ON m.code=p.module_code
  JOIN tenant_modules tm ON tm.module_code=m.code AND tm.tenant_id=$1
  WHERE p.code=$2 AND p.code <> 'hotels.create' AND p.code NOT LIKE 'platform.%' AND m.ready AND tm.entitled AND tm.enabled
 AND NOT EXISTS (SELECT 1 FROM hotels h WHERE h.tenant_id=$1 AND h.id=nullif($3,'')::uuid AND coalesce(to_jsonb(h)->'disabled_modules','[]'::jsonb) ? (CASE WHEN p.code LIKE 'rates.%' THEN 'SPECIAL_PRICING' ELSE p.module_code END))
)`

const sqlMembershipActive = `SELECT EXISTS(
  SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id
  WHERE m.tenant_id=$1 AND m.user_id=$2::uuid AND m.active AND u.active
)`

const sqlHotelOK = `SELECT EXISTS(SELECT 1 FROM hotels h WHERE h.tenant_id=$1 AND h.id=$2::uuid AND h.active)`

const sqlGrantInsert = `INSERT INTO user_permission_grants(tenant_id,user_id,permission_code,hotel_id,granted_by,reason)
VALUES($1,$2::uuid,$3,nullif($4,'')::uuid,$5::uuid,$6)
RETURNING id::text, version`

const sqlGrantGet = `SELECT user_id::text, permission_code, coalesce(hotel_id::text,''), version, revoked_at IS NOT NULL
FROM user_permission_grants
WHERE tenant_id=$1 AND id=$2::uuid
FOR UPDATE`

const sqlGrantsAtScope = `SELECT id::text, permission_code, version
FROM user_permission_grants
WHERE tenant_id=$1 AND user_id=$2::uuid AND revoked_at IS NULL
  AND hotel_id IS NOT DISTINCT FROM nullif($3,'')::uuid
ORDER BY id`

const sqlGrantRevoke = `UPDATE user_permission_grants
SET revoked_at=now(), revoked_by=$3::uuid, version=version+1, revoked_reason=$5
WHERE tenant_id=$1 AND id=$2::uuid AND revoked_at IS NULL AND version=$4
RETURNING version`

const sqlDelegationsForUser = `SELECT d.id, d.recipient_user_id, d.permission_code, d.hotel_id, d.action,
  coalesce(nullif(m.display_name,''), u.name) recipient,
  coalesce(h.name,'All hotels') hotel
FROM user_delegations d
JOIN memberships m ON m.tenant_id=d.tenant_id AND m.user_id=d.recipient_user_id
JOIN users u ON u.id=m.user_id
LEFT JOIN hotels h ON h.tenant_id=d.tenant_id AND h.id=d.hotel_id
WHERE d.tenant_id=$1 AND d.delegate_user_id=$2::uuid
  AND ($3::uuid IS NULL OR d.recipient_user_id=$3::uuid)
ORDER BY recipient, d.permission_code, hotel, d.action`

const sqlDelegationInsert = `INSERT INTO user_delegations(tenant_id,delegate_user_id,recipient_user_id,permission_code,hotel_id,action,created_by)
VALUES($1,$2::uuid,$3::uuid,$4,nullif($5,'')::uuid,$6,$7::uuid)
ON CONFLICT DO NOTHING RETURNING id::text`

const sqlDelegationDelete = `DELETE FROM user_delegations WHERE tenant_id=$1 AND id=$2::uuid
RETURNING delegate_user_id::text, recipient_user_id::text, permission_code, coalesce(hotel_id::text,''), action`

const sqlPermissionModuleState = `SELECT p.code, p.module_code, md.ready,
  coalesce(tm.enabled,false) AND NOT EXISTS (SELECT 1 FROM hotels h WHERE h.tenant_id=$1 AND h.id=$2 AND coalesce(to_jsonb(h)->'disabled_modules','[]'::jsonb) ? (CASE WHEN p.code LIKE 'rates.%' THEN 'SPECIAL_PRICING' ELSE p.module_code END)) enabled,
  coalesce(tm.entitled,false) entitled
FROM permissions p
JOIN modules md ON md.code=p.module_code
LEFT JOIN tenant_modules tm ON tm.module_code=p.module_code AND tm.tenant_id=$1 WHERE p.code <> 'hotels.create'`
