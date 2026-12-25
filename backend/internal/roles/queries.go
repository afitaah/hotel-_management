package roles

// SQL statements for this domain. Parameters are bound through pgx.
const sqlPostRoleInsert = `INSERT INTO roles(tenant_id,title,code) VALUES($1,$2,nullif($3,'')) RETURNING id::text`

const sqlPostRoleUpdate = `UPDATE roles SET title=$3 WHERE tenant_id=$1 AND id=$2 AND NOT system_role RETURNING id::text`

const sqlPostRoleDelete = `DELETE FROM role_permissions WHERE tenant_id=$1 AND role_id=$2`

const sqlPostRoleInsert2 = `INSERT INTO role_permissions VALUES($1,$2,$3) ON CONFLICT DO NOTHING`

const sqlPostRolePermissionAllowed = `SELECT EXISTS(SELECT 1 FROM permissions p WHERE p.code=$1 AND p.code <> 'hotels.create')`

// Serialize role edit and assignment against the same role before authorization checks.
const sqlLockRole = `SELECT id::text, system_role, coalesce(code,''), coalesce(template_code,'')
FROM roles WHERE tenant_id=$1 AND id=$2::uuid FOR UPDATE`

const sqlRolePermissionCodes = `SELECT permission_code FROM role_permissions WHERE permission_code <> 'hotels.create' AND tenant_id=$1 AND role_id=$2::uuid`

const sqlRoleAssignments = `SELECT a.user_id::text, coalesce(a.hotel_id::text,'')
FROM assignments a
WHERE a.tenant_id=$1 AND a.role_id=$2::uuid
ORDER BY a.user_id, a.hotel_id`

const sqlPostAssignmentInsert = `INSERT INTO assignments(tenant_id,user_id,role_id,hotel_id)
SELECT $1,$2,$3,nullif($4,'')::uuid
FROM roles r
WHERE r.tenant_id=$1 AND r.id=$3::uuid AND NOT r.system_role
RETURNING id::text, user_id::text, role_id::text, coalesce(hotel_id::text,'')`

const sqlPostAssignmentInsertOwner = `INSERT INTO assignments(tenant_id,user_id,role_id,hotel_id)
SELECT $1,$2,$3,nullif($4,'')::uuid
FROM roles r
WHERE r.tenant_id=$1 AND r.id=$3::uuid AND r.system_role
  AND (r.code='HOTEL_OWNER' OR r.template_code='HOTEL_OWNER')
RETURNING id::text, user_id::text, role_id::text, coalesce(hotel_id::text,'')`

const sqlPostRevokeDelete = `DELETE FROM assignments a USING roles r
WHERE a.tenant_id=$1 AND a.id=$2 AND r.id=a.role_id AND NOT r.system_role`

const sqlPostRevokeDeleteOwner = `DELETE FROM assignments a USING roles r
WHERE a.tenant_id=$1 AND a.id=$2::uuid AND r.id=a.role_id AND r.tenant_id=a.tenant_id
  AND r.system_role AND (r.code='HOTEL_OWNER' OR r.template_code='HOTEL_OWNER')`

const sqlAssignmentTarget = `SELECT a.user_id::text, a.role_id::text, coalesce(a.hotel_id::text,'')
FROM assignments a
WHERE a.tenant_id=$1 AND a.id=$2::uuid`

const sqlAssignmentHotelOK = `SELECT EXISTS(
  SELECT 1 FROM hotels h WHERE h.tenant_id=$1 AND h.id=$2::uuid AND h.active
)`
