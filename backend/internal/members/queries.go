package members

// SQL statements for this domain. Parameters are bound through pgx.
const sqlPostMemberInsert = `INSERT INTO users(email,name,password_hash) VALUES($1,$2,crypt($3,gen_salt('bf',12))) RETURNING id::text`

const sqlPostMemberInsert2 = `INSERT INTO memberships(tenant_id,user_id) VALUES($1,$2)`
