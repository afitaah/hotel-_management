-- Run with psql -X --csv -v tenant_id=<reviewed business UUID> -f scripts/owner-access-inventory.sql.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT set_config('app.tenant_id', :'tenant_id'::uuid::text, true) AS review_scope \gset

WITH owner_accounts AS (
  SELECT DISTINCT a.tenant_id, a.user_id
  FROM assignments a
  JOIN roles r ON r.tenant_id=a.tenant_id AND r.id=a.role_id
  WHERE a.tenant_id=:'tenant_id'::uuid AND r.system_role
    AND (r.code='HOTEL_OWNER' OR r.template_code='HOTEL_OWNER')
), permission_sources AS (
  SELECT o.tenant_id,o.user_id,a.hotel_id,a.id source_id,
    'assignment' source_type,r.title source_name,rp.permission_code
  FROM owner_accounts o
  JOIN assignments a ON a.tenant_id=o.tenant_id AND a.user_id=o.user_id
  JOIN roles r ON r.tenant_id=a.tenant_id AND r.id=a.role_id
  LEFT JOIN role_permissions rp ON rp.tenant_id=r.tenant_id AND rp.role_id=r.id

  UNION ALL

  SELECT o.tenant_id,o.user_id,g.hotel_id,g.id,'grant','Supplemental grant',g.permission_code
  FROM owner_accounts o
  JOIN user_permission_grants g ON g.tenant_id=o.tenant_id AND g.user_id=o.user_id
  WHERE g.revoked_at IS NULL
)
SELECT s.user_id,s.source_type,s.source_id,s.source_name,s.hotel_id,s.permission_code,
  u.active AND mb.active AND t.active AS active_member,
  COALESCE(m.ready AND tm.enabled AND tm.entitled, false) AS available_permission,
  COALESCE(s.permission_code NOT IN ('admin.manage','audit.view') OR s.hotel_id IS NULL, false) AS valid_scope,
  ARRAY(
    SELECT h.id FROM hotels h
    WHERE h.tenant_id=s.tenant_id AND h.active AND u.active AND mb.active AND t.active
      AND (s.hotel_id IS NULL OR s.hotel_id=h.id)
      AND m.ready AND tm.enabled AND tm.entitled
      AND (s.permission_code NOT IN ('admin.manage','audit.view') OR s.hotel_id IS NULL)
      AND EXISTS (
        SELECT 1 FROM assignments a
        WHERE a.tenant_id=s.tenant_id AND a.user_id=s.user_id
          AND (a.hotel_id IS NULL OR a.hotel_id=h.id)
      )
    ORDER BY h.id
  ) AS effective_hotel_ids
FROM permission_sources s
JOIN tenants t ON t.id=s.tenant_id
JOIN memberships mb ON mb.tenant_id=s.tenant_id AND mb.user_id=s.user_id
JOIN users u ON u.id=s.user_id
LEFT JOIN permissions p ON p.code=s.permission_code
LEFT JOIN modules m ON m.code=p.module_code
LEFT JOIN tenant_modules tm ON tm.tenant_id=s.tenant_id AND tm.module_code=m.code
ORDER BY s.user_id,s.source_type,s.source_id,s.permission_code;

COMMIT;
