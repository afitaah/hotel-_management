package menus

// SQL statements for this domain. Parameters are bound through pgx.
const sqlPostMenuInsert = `INSERT INTO tenant_menus(tenant_id,menu_code,title,sort_order,visible) VALUES($1,$2,$3,$4::int,$5) ON CONFLICT(tenant_id,menu_code) DO UPDATE SET title=excluded.title,sort_order=excluded.sort_order,visible=excluded.visible`
