package guests

// SQL statements for this domain. Parameters are bound through pgx.
const sqlGetGuestsSelect = `SELECT id,name,phone,email,nationality,id_type,id_number FROM guests WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 500`

const sqlPostGuestsInsert = `INSERT INTO guests(tenant_id,name,phone,email,nationality,id_type,id_number) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id::text`

const sqlPostGuestsUpdate = `UPDATE guests SET name=$3,phone=$4,email=$5,nationality=$6,id_type=$7,id_number=$8 WHERE tenant_id=$1 AND id=$2`

const sqlGuestDuplicate = `
SELECT CASE
  WHEN $3 <> '' AND EXISTS(
    SELECT 1 FROM guests g
    WHERE g.tenant_id=$1 AND lower(g.id_number)=lower($3) AND ($2='' OR g.id::text<>$2)
  ) THEN 'id_number'
  WHEN $4 <> '' AND EXISTS(
    SELECT 1 FROM guests g
    WHERE g.tenant_id=$1 AND g.phone=$4 AND ($2='' OR g.id::text<>$2)
  ) THEN 'phone'
  ELSE ''
END`
