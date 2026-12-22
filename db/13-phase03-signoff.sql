-- Phase 03 sign-off: platform capability split + staff role templates.

-- Seed full capabilities only when migrating administrators from the legacy flag.
-- Later runs preserve the capability set each administrator was assigned.
DO $$
BEGIN
  IF to_regclass('public.platform_capabilities') IS NOT NULL THEN
    RETURN;
  END IF;

  CREATE TABLE platform_capabilities (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    capability text NOT NULL CHECK (capability IN (
      'tenants.manage',
      'tenant_workspace.enter',
      'tenant_config.manage',
      'tenant_operations.manage',
      'access.delegate',
      'audit.view'
    )),
    PRIMARY KEY (user_id, capability)
  );

  INSERT INTO platform_capabilities(user_id, capability)
  SELECT u.id, c.capability
  FROM users u
  CROSS JOIN (VALUES
    ('tenants.manage'),
    ('tenant_workspace.enter'),
    ('tenant_config.manage'),
    ('tenant_operations.manage'),
    ('access.delegate'),
    ('audit.view')
  ) AS c(capability)
  WHERE u.platform_admin;
END $$;

GRANT SELECT, INSERT, DELETE ON platform_capabilities TO hms_app;

-- Keep custom titles and choose the first available display title for each missing template.
INSERT INTO roles(tenant_id, title, system_role, code, template_code)
SELECT t.id, available.title, false, x.code, x.code
FROM tenants t
CROSS JOIN (VALUES
  ('Manager', 'HOTEL_MANAGER'),
  ('Cashier', 'CASHIER'),
  ('Housekeeping', 'HOUSEKEEPING'),
  ('Night Auditor', 'NIGHT_AUDITOR')
) AS x(title, code)
CROSS JOIN LATERAL (
  SELECT candidate.title
  FROM generate_series(0, (
    SELECT count(*) FROM roles r WHERE r.tenant_id = t.id
  )) AS suffix(n)
  CROSS JOIN LATERAL (VALUES (
    CASE suffix.n
      WHEN 0 THEN x.title
      WHEN 1 THEN format('%s (template)', x.title)
      ELSE format('%s (template %s)', x.title, suffix.n)
    END
  )) AS candidate(title)
  WHERE NOT EXISTS (
    SELECT 1 FROM roles r WHERE r.tenant_id = t.id AND r.title = candidate.title
  )
  ORDER BY suffix.n
  LIMIT 1
) AS available
WHERE NOT EXISTS (
  SELECT 1 FROM roles r WHERE r.tenant_id = t.id AND r.code = x.code
)
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions(tenant_id, role_id, permission_code)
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
WHERE r.template_code IN ('HOTEL_MANAGER', 'CASHIER', 'HOUSEKEEPING', 'NIGHT_AUDITOR')
ON CONFLICT DO NOTHING;
