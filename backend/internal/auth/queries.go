package auth

// SQL statements for this domain. Parameters are bound through pgx.
const sqlIdentitySelect = `SELECT u.id::text,u.name,u.platform_admin FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.active`

const sqlLoginSelect = `SELECT id::text,name,platform_admin FROM users WHERE email=$1 AND active AND password_hash=crypt($2,password_hash)`

const sqlLoginInsert = `INSERT INTO sessions VALUES($1,$2,now()+interval '8 hours')`

const sqlWorkspacesSelect = `SELECT t.id::text,t.name FROM memberships m JOIN tenants t ON t.id=m.tenant_id WHERE m.user_id=$1 AND m.active AND t.active ORDER BY t.name`

const sqlWorkspacesSelect2 = `SELECT h.id,h.name,h.code FROM hotels h WHERE h.tenant_id=$1 AND h.active AND EXISTS(SELECT 1 FROM assignments a WHERE a.tenant_id=h.tenant_id AND a.user_id=$2 AND (a.hotel_id IS NULL OR a.hotel_id=h.id)) ORDER BY h.name`

const sqlLogoutDelete = `DELETE FROM sessions WHERE token_hash=$1`
