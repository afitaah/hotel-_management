package members

// SQL statements for this domain. Parameters are bound through pgx.
const sqlPostMemberInsert = `INSERT INTO users(email,name,password_hash) VALUES($1,$2,crypt($3,gen_salt('bf',12))) RETURNING id::text`

const sqlPostMemberInsert2 = `INSERT INTO memberships(tenant_id,user_id,display_name) VALUES($1,$2,$3)`

const sqlPostMemberActive = `UPDATE memberships SET active=$3 WHERE tenant_id=$1 AND user_id=$2::uuid`

// Tenant-local display name — does not rewrite the shared users.name identity.
const sqlPostMemberUpdateName = `UPDATE memberships SET display_name=$3
WHERE tenant_id=$1 AND user_id=$2::uuid AND active`

const sqlMemberBeforeName = `SELECT coalesce(nullif(m.display_name,''), u.name)
FROM memberships m JOIN users u ON u.id=m.user_id
WHERE m.tenant_id=$1 AND m.user_id=$2::uuid`
