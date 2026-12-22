package platform

// SQL statements for this domain. Parameters are bound through pgx.
const sqlHandleSelect = `SELECT id,code,name,active,currency,created_at,smoke_test,
  (SELECT count(*)::int FROM hotels h WHERE h.tenant_id=tenants.id AND h.active) AS hotel_count,
  (SELECT count(*)::int FROM memberships m WHERE m.tenant_id=tenants.id AND m.active) AS user_count
FROM tenants ORDER BY created_at DESC`

const sqlBusinessSelect = `SELECT id,code,name,active,currency,created_at,smoke_test FROM tenants WHERE id=$1`

const sqlBusinessHotels = `SELECT id,code,name,active,business_date,tax_rate FROM hotels WHERE tenant_id=$1 ORDER BY name`

const sqlBusinessModules = `SELECT m.code,m.title,m.core,m.ready,
  coalesce(tm.entitled,false) entitled,
  coalesce(tm.enabled,false) enabled
FROM modules m
LEFT JOIN tenant_modules tm ON tm.module_code=m.code AND tm.tenant_id=$1
ORDER BY m.core DESC, m.title`

const sqlModuleRegistry = `SELECT code, title, core, ready FROM modules WHERE code=$1`

const sqlEntitleModule = `INSERT INTO tenant_modules(tenant_id,module_code,enabled,entitled)
SELECT $1, code, core, $3
FROM modules
WHERE code=$2 AND (ready OR core)
ON CONFLICT(tenant_id,module_code) DO UPDATE
SET entitled=EXCLUDED.entitled,
    enabled=CASE
      WHEN (SELECT core FROM modules WHERE code=tenant_modules.module_code) THEN true
      WHEN EXCLUDED.entitled THEN tenant_modules.enabled
      ELSE false
    END
RETURNING enabled, entitled`

const sqlModuleBefore = `SELECT coalesce(tm.enabled,false), coalesce(tm.entitled,false)
FROM modules m
LEFT JOIN tenant_modules tm ON tm.module_code=m.code AND tm.tenant_id=$1
WHERE m.code=$2`

const sqlHandleInsert5 = `INSERT INTO tenant_modules(tenant_id,module_code,enabled,entitled)
SELECT $1,m.code,
  m.core OR (m.code='HOUSEKEEPING' AND m.ready AND NOT EXISTS (
    SELECT 1 FROM module_dependencies d JOIN modules dep ON dep.code=d.depends_on
    WHERE d.module_code=m.code AND (NOT dep.core OR NOT dep.ready)
  )),
  m.core OR (m.code='HOUSEKEEPING' AND m.ready)
FROM modules m`

const sqlEnterTarget = `SELECT t.id::text,t.name,t.active,h.id::text,h.name,h.active
FROM tenants t JOIN hotels h ON h.tenant_id=t.id
WHERE t.id=$1::uuid AND h.id=$2::uuid`

const sqlManagementInsert = `INSERT INTO management_sessions(token_hash,user_id,login_session_hash,tenant_id,hotel_id,reason,expires_at)
VALUES($1,$2::uuid,$3,$4::uuid,$5::uuid,$6,now()+interval '2 hours')
RETURNING id::text, expires_at`

const sqlManagementRevoke = `UPDATE management_sessions SET revoked_at=now()
WHERE token_hash=$1 AND user_id=$2::uuid AND login_session_hash=$3 AND revoked_at IS NULL
RETURNING id::text, tenant_id::text, hotel_id::text, reason`

const sqlHandleInsert = `INSERT INTO tenants(code,name,smoke_test) VALUES($1,$2,$3) RETURNING id::text`

const sqlHandleInsert2 = `INSERT INTO users(email,name,password_hash) VALUES($1,$2,crypt($3,gen_salt('bf',12))) RETURNING id::text`

const sqlHandleInsert3 = `INSERT INTO memberships(tenant_id,user_id) VALUES($1,$2)`

const sqlHandleInsert4 = `INSERT INTO hotels(tenant_id,code,name,business_date) SELECT id,'MAIN',$2,(now() AT TIME ZONE timezone)::date FROM tenants WHERE id=$1 RETURNING id::text`

const sqlHandleInsert6 = `INSERT INTO roles(tenant_id,title,system_role,code,template_code) VALUES($1,'Owner',true,'HOTEL_OWNER','HOTEL_OWNER') RETURNING id::text`

const sqlHandleInsert7 = `INSERT INTO role_permissions(tenant_id,role_id,permission_code) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`

const sqlSeedStaffTemplates = `INSERT INTO roles(tenant_id, title, system_role, code, template_code)
SELECT $1::uuid, x.title, false, x.code, x.code
FROM (VALUES
  ('Manager', 'HOTEL_MANAGER'),
  ('Cashier', 'CASHIER'),
  ('Housekeeping', 'HOUSEKEEPING'),
  ('Night Auditor', 'NIGHT_AUDITOR')
) AS x(title, code)
WHERE NOT EXISTS (
  SELECT 1 FROM roles r WHERE r.tenant_id=$1::uuid AND r.code=x.code
)`

const sqlSeedStaffTemplatePerms = `INSERT INTO role_permissions(tenant_id, role_id, permission_code)
SELECT r.tenant_id, r.id, p.code
FROM roles r
JOIN (VALUES
  ('HOTEL_MANAGER', 'dashboard.view'),
  ('HOTEL_MANAGER', 'rooms.view'),
  ('HOTEL_MANAGER', 'room_types.view'),
  ('HOTEL_MANAGER', 'rates.view'),
  ('HOTEL_MANAGER', 'guests.view'),
  ('HOTEL_MANAGER', 'guests.create'),
  ('HOTEL_MANAGER', 'reservations.view'),
  ('HOTEL_MANAGER', 'reservations.create'),
  ('HOTEL_MANAGER', 'reservations.cancel'),
  ('HOTEL_MANAGER', 'stays.check_in'),
  ('HOTEL_MANAGER', 'stays.check_out'),
  ('HOTEL_MANAGER', 'folios.view'),
  ('HOTEL_MANAGER', 'payments.collect'),
  ('HOTEL_MANAGER', 'housekeeping.view'),
  ('HOTEL_MANAGER', 'night_audit.view'),
  ('CASHIER', 'dashboard.view'),
  ('CASHIER', 'guests.view'),
  ('CASHIER', 'reservations.view'),
  ('CASHIER', 'folios.view'),
  ('CASHIER', 'folios.charge'),
  ('CASHIER', 'payments.collect'),
  ('CASHIER', 'folios.reverse'),
  ('HOUSEKEEPING', 'dashboard.view'),
  ('HOUSEKEEPING', 'rooms.view'),
  ('HOUSEKEEPING', 'rooms.ready'),
  ('HOUSEKEEPING', 'housekeeping.view'),
  ('HOUSEKEEPING', 'housekeeping.manage'),
  ('NIGHT_AUDITOR', 'dashboard.view'),
  ('NIGHT_AUDITOR', 'rooms.view'),
  ('NIGHT_AUDITOR', 'reservations.view'),
  ('NIGHT_AUDITOR', 'folios.view'),
  ('NIGHT_AUDITOR', 'night_audit.view'),
  ('NIGHT_AUDITOR', 'night_audit.close')
) AS p(template_code, code) ON p.template_code = r.template_code
WHERE r.tenant_id=$1::uuid
  AND r.template_code IN ('HOTEL_MANAGER', 'CASHIER', 'HOUSEKEEPING', 'NIGHT_AUDITOR')
ON CONFLICT DO NOTHING`

const sqlHandleInsert8 = `INSERT INTO assignments(tenant_id,user_id,role_id) VALUES($1,$2,$3)`

const sqlTenantStatusBefore = `SELECT name,active FROM tenants WHERE id=$1 FOR NO KEY UPDATE`

const sqlHandleUpdate = `UPDATE tenants SET active=$2 WHERE id=$1`
