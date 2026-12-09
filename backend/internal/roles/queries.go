package roles

// SQL statements for this domain. Parameters are bound through pgx.
const sqlPostRoleInsert = `INSERT INTO roles(tenant_id,title) VALUES($1,$2) RETURNING id::text`

const sqlPostRoleUpdate = `UPDATE roles SET title=$3 WHERE tenant_id=$1 AND id=$2 AND NOT system_role RETURNING id::text`

const sqlPostRoleDelete = `DELETE FROM role_permissions WHERE tenant_id=$1 AND role_id=$2`

const sqlPostRoleInsert2 = `INSERT INTO role_permissions VALUES($1,$2,$3) ON CONFLICT DO NOTHING`

const sqlPostAssignmentInsert = `INSERT INTO assignments(tenant_id,user_id,role_id,hotel_id) VALUES($1,$2,$3,nullif($4,'')::uuid)`

const sqlPostRevokeDelete = `DELETE FROM assignments a USING roles r WHERE a.tenant_id=$1 AND a.id=$2 AND r.id=a.role_id AND NOT r.system_role`
