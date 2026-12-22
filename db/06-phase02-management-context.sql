-- Phase 02: platform administrator management sessions (no fake memberships).
CREATE TABLE IF NOT EXISTS management_sessions(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text UNIQUE NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  login_session_hash text NOT NULL,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  hotel_id uuid NOT NULL,
  reason text NOT NULL CHECK (length(trim(reason)) >= 3),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  FOREIGN KEY (tenant_id, hotel_id) REFERENCES hotels(tenant_id, id)
);

CREATE INDEX IF NOT EXISTS management_sessions_user ON management_sessions(user_id, revoked_at, expires_at);
CREATE INDEX IF NOT EXISTS management_sessions_tenant ON management_sessions(tenant_id, hotel_id);

GRANT SELECT, INSERT, UPDATE ON management_sessions TO hms_app;
