-- Phase 03: granular permissions, role template metadata, legacy capability mapping.
-- Existing roles keep equivalent access. New owners use monitoring template in app code.

ALTER TABLE roles ADD COLUMN IF NOT EXISTS code text;
ALTER TABLE roles ADD COLUMN IF NOT EXISTS template_code text;

UPDATE roles SET code = 'HOTEL_OWNER', template_code = 'HOTEL_OWNER'
WHERE system_role AND title = 'Owner' AND (code IS NULL OR code = '');
UPDATE roles SET code = 'RECEPTIONIST', template_code = 'RECEPTIONIST'
WHERE title = 'Receptionist' AND (code IS NULL OR code = '');

CREATE UNIQUE INDEX IF NOT EXISTS roles_tenant_code_uq
  ON roles(tenant_id, code) WHERE code IS NOT NULL AND code <> '';

INSERT INTO permissions(code, module_code, title) VALUES
  ('rates.view','PMS','View tariffs'),
  ('rates.create','PMS','Create tariffs'),
  ('rates.update','PMS','Update tariffs'),
  ('room_types.view','PMS','View room types'),
  ('room_types.create','PMS','Create room types'),
  ('room_types.update','PMS','Update room types'),
  ('room_types.deactivate','PMS','Retire room types'),
  ('rooms.create','PMS','Create rooms'),
  ('rooms.update','PMS','Update rooms'),
  ('rooms.deactivate','PMS','Deactivate rooms'),
  ('rooms.ready','PMS','Mark room ready'),
  ('hotels.view','ADMIN','View hotels'),
  ('hotels.create','ADMIN','Create hotels'),
  ('hotels.update','ADMIN','Update hotels'),
  ('hotels.deactivate','ADMIN','Deactivate hotels'),
  ('members.view','ADMIN','View users'),
  ('members.create','ADMIN','Create users'),
  ('members.update','ADMIN','Update users'),
  ('members.deactivate','ADMIN','Deactivate users'),
  ('roles.view','ADMIN','View roles'),
  ('roles.create','ADMIN','Create roles'),
  ('roles.update','ADMIN','Update roles'),
  ('roles.assign','ADMIN','Assign roles'),
  ('roles.revoke','ADMIN','Revoke roles'),
  ('menus.view','ADMIN','View menus'),
  ('menus.manage','ADMIN','Manage menus'),
  ('modules.view','ADMIN','View modules'),
  ('modules.manage','ADMIN','Manage modules'),
  ('payments.refund','BILLING','Refund folio credit'),
  ('night_audit.view','BILLING','View night audit'),
  ('night_audit.close','BILLING','Close business date')
ON CONFLICT DO NOTHING;

-- Map legacy broad grants to granular equivalents for existing roles.
INSERT INTO role_permissions(tenant_id, role_id, permission_code)
SELECT rp.tenant_id, rp.role_id, x.new_code
FROM role_permissions rp
JOIN (VALUES
  ('rooms.manage','rates.view'),
  ('rooms.manage','rates.create'),
  ('rooms.manage','rates.update'),
  ('rooms.manage','room_types.view'),
  ('rooms.manage','room_types.create'),
  ('rooms.manage','room_types.update'),
  ('rooms.manage','room_types.deactivate'),
  ('rooms.manage','rooms.create'),
  ('rooms.manage','rooms.update'),
  ('rooms.manage','rooms.deactivate'),
  ('rooms.manage','rooms.ready'),
  ('rooms.view','rates.view'),
  ('rooms.view','room_types.view'),
  ('admin.manage','hotels.view'),
  ('admin.manage','hotels.create'),
  ('admin.manage','hotels.update'),
  ('admin.manage','hotels.deactivate'),
  ('admin.manage','members.view'),
  ('admin.manage','members.create'),
  ('admin.manage','members.update'),
  ('admin.manage','members.deactivate'),
  ('admin.manage','roles.view'),
  ('admin.manage','roles.create'),
  ('admin.manage','roles.update'),
  ('admin.manage','roles.assign'),
  ('admin.manage','roles.revoke'),
  ('admin.manage','menus.view'),
  ('admin.manage','menus.manage'),
  ('admin.manage','modules.view'),
  ('admin.manage','modules.manage'),
  ('audit.close','night_audit.view'),
  ('audit.close','night_audit.close')
) AS x(old_code, new_code) ON x.old_code = rp.permission_code
ON CONFLICT DO NOTHING;

-- Existing system Owner roles keep refund capability; payment collection alone does not imply refund.
INSERT INTO role_permissions(tenant_id, role_id, permission_code)
SELECT rp.tenant_id, rp.role_id, 'payments.refund'
FROM role_permissions rp
JOIN roles r ON r.id = rp.role_id AND r.tenant_id = rp.tenant_id
WHERE rp.permission_code = 'payments.collect' AND r.system_role
ON CONFLICT DO NOTHING;

UPDATE menus SET permission_code = 'night_audit.view' WHERE code = 'NIGHT';
UPDATE menus SET permission_code = 'hotels.view' WHERE code = 'ADMIN';
