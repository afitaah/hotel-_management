package guests

// SQL statements for this domain. Parameters are bound through pgx.
const sqlGetGuestsSelect = `SELECT id,name,phone,email,nationality FROM guests WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 500`

const sqlPostGuestsInsert = `INSERT INTO guests(tenant_id,name,phone,email,nationality) VALUES($1,$2,$3,$4,$5)`
