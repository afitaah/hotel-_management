-- Phase 05: scoped supplemental permission grants (not supplemental roles).

CREATE TABLE IF NOT EXISTS user_permission_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  user_id uuid NOT NULL,
  permission_code text NOT NULL REFERENCES permissions(code),
  hotel_id uuid,
  granted_by uuid NOT NULL REFERENCES users(id),
  reason text NOT NULL CHECK (length(trim(reason)) >= 3),
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revoked_by uuid REFERENCES users(id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES memberships(tenant_id, user_id),
  FOREIGN KEY (tenant_id, hotel_id) REFERENCES hotels(tenant_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS user_permission_grants_active_uq
  ON user_permission_grants (tenant_id, user_id, permission_code, hotel_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS user_permission_grants_user
  ON user_permission_grants (tenant_id, user_id)
  WHERE revoked_at IS NULL;

ALTER TABLE user_permission_grants ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  CREATE POLICY tenant_isolation ON user_permission_grants
    USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

GRANT SELECT, INSERT, UPDATE ON user_permission_grants TO hms_app;
