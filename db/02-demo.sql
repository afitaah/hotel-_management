-- Local development fixtures. Password comes from the container environment.
DO $$ BEGIN
 IF EXISTS (SELECT FROM pg_namespace WHERE nspname='control' AND
            EXISTS (SELECT FROM pg_namespace WHERE nspname='site_et'))
 THEN RAISE EXCEPTION 'Demo data is forbidden on production installations'; END IF;
END $$;
\getenv hms_demo_password HMS_DEMO_PASSWORD
INSERT INTO users(id,email,name,password_hash,platform_admin) VALUES ('00000000-0000-4000-8000-000000000001','platform@demo.local','Platform operator',crypt(:'hms_demo_password',gen_salt('bf',12)),true),('00000000-0000-4000-8000-000000000002','owner@demo.local','Amina Hassan',crypt(:'hms_demo_password',gen_salt('bf',12)),false),('00000000-0000-4000-8000-000000000003','desk@demo.local','Reception team',crypt(:'hms_demo_password',gen_salt('bf',12)),false);
INSERT INTO platform_capabilities(user_id, capability)
SELECT '00000000-0000-4000-8000-000000000001'::uuid, c.capability
FROM (VALUES
  ('tenants.manage'),
  ('hotel_sales.view'),
  ('subscriptions.manage'),
  ('invoices.view'),('invoices.issue'),('invoices.collect'),('invoices.approve'),
  ('tenant_workspace.enter'),
  ('tenant_config.manage'),
  ('tenant_operations.manage'),
  ('access.delegate'),
  ('audit.view')
) AS c(capability);
INSERT INTO tenants(id,code,name,country,currency,timezone) VALUES ('10000000-0000-4000-8000-000000000001','ROYAL','Royal Hotel Group','ET','ETB','Africa/Addis_Ababa');
INSERT INTO memberships VALUES ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002',true),('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003',true);
INSERT INTO hotels(id,tenant_id,code,name,tax_rate) VALUES ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','JIG','Royal Hotel Jigjiga',15),('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','ADD','Royal Hotel Addis Ababa',15);
INSERT INTO tenant_modules(tenant_id,module_code,enabled,entitled)
SELECT '10000000-0000-4000-8000-000000000001',code,
  ready AND (core OR code='HOUSEKEEPING'),ready AND (core OR code='HOUSEKEEPING')
FROM modules;
INSERT INTO roles(id,tenant_id,title,system_role,code,template_code) VALUES
 ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Owner',true,'HOTEL_OWNER','HOTEL_OWNER'),
 ('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Receptionist',false,'RECEPTIONIST','RECEPTIONIST'),
 ('30000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','Manager',false,'HOTEL_MANAGER','HOTEL_MANAGER'),
 ('30000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001','Cashier',false,'CASHIER','CASHIER'),
 ('30000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000001','Housekeeping',false,'HOUSEKEEPING','HOUSEKEEPING'),
 ('30000000-0000-4000-8000-000000000006','10000000-0000-4000-8000-000000000001','Night Auditor',false,'NIGHT_AUDITOR','NIGHT_AUDITOR');
INSERT INTO role_permissions SELECT '10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',code FROM permissions WHERE module_code <> 'LAUNDRY';
INSERT INTO role_permissions SELECT '10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000002',code FROM permissions WHERE code IN ('dashboard.view','rooms.view','room_types.view','rates.view','guests.view','guests.create','reservations.view','reservations.create','reservations.cancel','stays.check_in','stays.extend','stays.check_out','folios.view','payments.collect');
INSERT INTO role_permissions SELECT '10000000-0000-4000-8000-000000000001', r.id, p.code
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
WHERE r.tenant_id='10000000-0000-4000-8000-000000000001'
  AND r.template_code IN ('HOTEL_MANAGER', 'CASHIER', 'HOUSEKEEPING', 'NIGHT_AUDITOR');
INSERT INTO assignments(tenant_id,user_id,role_id,hotel_id) VALUES ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000001',NULL),('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001');
INSERT INTO room_types(id,tenant_id,hotel_id,name,rate,capacity,type_code) VALUES ('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Standard',2500,2,'STD001'),('40000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Deluxe',3500,2,'DLX002');
INSERT INTO rooms(tenant_id,hotel_id,type_id,number,floor) SELECT '10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',CASE WHEN n<201 THEN '40000000-0000-4000-8000-000000000001'::uuid ELSE '40000000-0000-4000-8000-000000000002'::uuid END,n::text,CASE WHEN n<201 THEN 'First floor' ELSE 'Second floor' END FROM unnest(ARRAY[101,102,103,104,105,106,201,202,203,204,205,206]) n;
INSERT INTO guests(tenant_id,hotel_id,name,phone,nationality) VALUES ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Ahmed Mohamed','0900000001','Ethiopian'),('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Sara Ali','0900000002','Ethiopian');
UPDATE memberships m SET display_name=u.name FROM users u WHERE u.id=m.user_id AND m.tenant_id='10000000-0000-4000-8000-000000000001';
INSERT INTO reservations(tenant_id,hotel_id,room_id,guest_id,arrival,departure,nightly_rate) SELECT r.tenant_id,r.hotel_id,r.id,g.id,CURRENT_DATE,CURRENT_DATE+2,3500 FROM rooms r JOIN guests g ON g.name='Ahmed Mohamed' WHERE r.number='204';
INSERT INTO folios(tenant_id,hotel_id,reservation_id) SELECT tenant_id,hotel_id,id FROM reservations;
