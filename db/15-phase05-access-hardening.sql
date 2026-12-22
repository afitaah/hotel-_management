-- Preserve grant history while enforcing one active grant per permission and scope.
ALTER TABLE user_permission_grants ADD COLUMN IF NOT EXISTS revoked_reason text;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_index
    WHERE indexrelid = to_regclass('user_permission_grants_active_uq') AND indnullsnotdistinct
  ) THEN
    RETURN;
  END IF;
  LOCK TABLE user_permission_grants IN SHARE ROW EXCLUSIVE MODE;
  WITH ranked AS (
    SELECT id, row_number() OVER (
      PARTITION BY tenant_id, user_id, permission_code, hotel_id ORDER BY created_at, id
    ) AS position
    FROM user_permission_grants WHERE revoked_at IS NULL
  )
  UPDATE user_permission_grants g
  SET revoked_at=now(), revoked_reason='Duplicate active grant consolidated during upgrade.', version=g.version+1
  FROM ranked WHERE g.id=ranked.id AND ranked.position>1;

  DROP INDEX IF EXISTS user_permission_grants_active_uq;
  CREATE UNIQUE INDEX user_permission_grants_active_uq
    ON user_permission_grants (tenant_id, user_id, permission_code, hotel_id)
    NULLS NOT DISTINCT WHERE revoked_at IS NULL;
END $$;

CREATE TABLE IF NOT EXISTS user_delegations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  delegate_user_id uuid NOT NULL,
  recipient_user_id uuid NOT NULL,
  permission_code text NOT NULL REFERENCES permissions(code),
  hotel_id uuid,
  action text NOT NULL CHECK (action IN ('grant', 'revoke')),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (delegate_user_id <> recipient_user_id),
  UNIQUE NULLS NOT DISTINCT (tenant_id, delegate_user_id, recipient_user_id, permission_code, hotel_id, action),
  FOREIGN KEY (tenant_id, delegate_user_id) REFERENCES memberships(tenant_id, user_id),
  FOREIGN KEY (tenant_id, recipient_user_id) REFERENCES memberships(tenant_id, user_id),
  FOREIGN KEY (tenant_id, hotel_id) REFERENCES hotels(tenant_id, id)
);

ALTER TABLE user_delegations ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  CREATE POLICY tenant_isolation ON user_delegations
    USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

GRANT SELECT, INSERT, DELETE ON user_delegations TO hms_app;
-- PostgreSQL requires UPDATE privilege on a column to lock a rule during use.
GRANT UPDATE (id) ON user_delegations TO hms_app;
