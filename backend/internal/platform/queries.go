package platform

// Signed entries include reversals on their posting date. Return decimal strings
// so the fee preview can round once per hotel without floating-point arithmetic.
const sqlRevenue = `SELECT coalesce(jsonb_agg(s ORDER BY s.name,s.id),'[]'::jsonb) FROM (
 SELECT h.id,h.name,h.code,t.name business,t.currency,h.active AND t.active AS active,
   h.business_date AS open_day,
   (SELECT count(*) FROM night_audits a
      WHERE a.tenant_id=h.tenant_id AND a.hotel_id=h.id
        AND a.business_date >= $2::date AND a.business_date < $2::date + interval '1 month') AS closed_days,
   extract(day FROM $2::date + interval '1 month' - interval '1 day')::int AS month_days,
   coalesce(sum(e.amount) FILTER (WHERE e.kind='CHARGE' AND e.category='ROOM'),0)::text AS rooms,
   coalesce(sum(e.amount) FILTER (WHERE e.kind='CHARGE' AND e.category<>'TAX'),0)::text AS sales,
   coalesce(sum(e.amount) FILTER (WHERE e.kind='CHARGE' AND e.category='TAX'),0)::text AS tax,
   coalesce(sum(e.amount) FILTER (WHERE e.kind='PAYMENT'),0)::text AS collected
 FROM hotels h JOIN tenants t ON t.id=h.tenant_id
 LEFT JOIN folio_entries e ON e.tenant_id=h.tenant_id AND e.hotel_id=h.id
   AND e.business_date >= $2::date AND e.business_date < $2::date + interval '1 month'
 WHERE h.tenant_id=$1 AND NOT t.smoke_test
 GROUP BY h.id,t.id
) s`

// SQL statements for this domain. Parameters are bound through pgx.
const sqlHandleSelect = `WITH properties AS (
 SELECT h.id,h.code,h.name,h.active,h.business_date,
   CASE WHEN $2 THEN (SELECT string_agg(DISTINCT u.name,', ') FROM assignments a JOIN roles r ON r.id=a.role_id
     JOIN users u ON u.id=a.user_id JOIN memberships m ON m.tenant_id=a.tenant_id AND m.user_id=a.user_id
     WHERE a.tenant_id=$1 AND a.hotel_id=h.id AND r.system_role AND r.code='HOTEL_OWNER' AND m.active AND u.active) END AS owners,
   (SELECT count(*) FROM room_types rt WHERE rt.tenant_id=$1 AND rt.hotel_id=h.id AND rt.active) AS types,
   (SELECT count(*) FROM rooms r JOIN room_types rt ON rt.id=r.type_id AND rt.active
    WHERE r.tenant_id=$1 AND r.hotel_id=h.id AND r.active) AS rooms,
   EXISTS(SELECT 1 FROM assignments a JOIN memberships m ON m.user_id=a.user_id AND m.tenant_id=a.tenant_id
     JOIN users u ON u.id=m.user_id JOIN role_permissions rp ON rp.role_id=a.role_id AND rp.tenant_id=a.tenant_id
     WHERE a.tenant_id=$1 AND (a.hotel_id=h.id OR a.hotel_id IS NULL) AND m.active AND u.active
     AND rp.permission_code='reservations.create') AS booking_staff
 FROM hotels h WHERE h.tenant_id=$1
)
SELECT to_jsonb(summary) FROM (
 SELECT id,code,name,active,currency,timezone,created_at,smoke_test,
  (SELECT count(*) FROM properties WHERE active) AS hotel_count,
  (SELECT count(*) FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.tenant_id=$1 AND m.active AND u.active) AS user_count,
  (SELECT coalesce(jsonb_agg(p ORDER BY p.name,p.id),'[]') FROM properties p) hotels,
  CASE WHEN $2 THEN (SELECT string_agg(DISTINCT u.name,', ') FROM assignments a JOIN roles r ON r.id=a.role_id
     JOIN users u ON u.id=a.user_id JOIN memberships m ON m.tenant_id=a.tenant_id AND m.user_id=a.user_id
     WHERE a.tenant_id=$1 AND a.hotel_id IS NULL AND r.system_role AND r.code='HOTEL_OWNER' AND m.active AND u.active) END AS owners
 FROM tenants WHERE id=$1
) summary`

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

const sqlManagementOpen = `UPDATE sessions
SET management_hash=$1,managed_tenant=$4,managed_hotel=$5,
 management_until=LEAST(now()+interval '2 hours',expires_at,created_at+interval '8 hours')
WHERE user_id=$2 AND token_hash=$3 AND expires_at>clock_timestamp()
 AND last_seen_at>clock_timestamp()-interval '30 minutes' AND created_at>clock_timestamp()-interval '8 hours'
RETURNING management_until`

const sqlManagementRevoke = `UPDATE sessions SET management_hash=NULL,managed_tenant=NULL,
 managed_hotel=NULL,management_until=NULL WHERE management_hash=$1 AND user_id=$2 AND token_hash=$3`

const sqlHandleInsert = `INSERT INTO tenants(code,name,smoke_test,currency,timezone,country) VALUES($1,$2,$3,$4,$5,$6) RETURNING id::text`

const sqlHandleInsert2 = `INSERT INTO users(email,name,password_hash) VALUES($1,$2,crypt($3,gen_salt('bf',12))) RETURNING id::text`

const sqlHandleInsert3 = `INSERT INTO memberships(tenant_id,user_id) VALUES($1,$2)`

const sqlHandleInsert4 = `INSERT INTO hotels(tenant_id,code,name,tax_rate,business_date) SELECT id,'MAIN',$2,$3::numeric,(now() AT TIME ZONE timezone)::date FROM tenants WHERE id=$1 RETURNING id::text`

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
  ('HOTEL_MANAGER', 'expenses.view'),
  ('HOTEL_MANAGER', 'expenses.create'),
  ('HOTEL_MANAGER', 'rooms.view'),
  ('HOTEL_MANAGER', 'room_types.view'),
  ('HOTEL_MANAGER', 'rates.view'),
  ('HOTEL_MANAGER', 'guests.view'),
  ('HOTEL_MANAGER', 'guests.create'),
  ('HOTEL_MANAGER', 'reservations.view'),
  ('HOTEL_MANAGER', 'reservations.create'),
  ('HOTEL_MANAGER', 'reservations.cancel'),
  ('HOTEL_MANAGER', 'stays.check_in'),
  ('HOTEL_MANAGER', 'stays.extend'),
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
