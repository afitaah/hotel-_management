BEGIN;

CREATE TABLE IF NOT EXISTS account_security_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  action text NOT NULL CHECK (action IN (
    'password.reset', 'password.change', 'mfa.enrollment_started',
    'mfa.enrollment_cancelled', 'mfa.enabled', 'mfa.disabled'
  )),
  mode text NOT NULL CHECK (mode IN ('session', 'password_recovery')),
  result text NOT NULL DEFAULT 'success' CHECK (result = 'success'),
  request_id text NOT NULL,
  before_state jsonb NOT NULL,
  after_state jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS account_security_events_user_date
  ON account_security_events(user_id,created_at DESC);

CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS password_resets_pending_user ON password_resets(user_id) WHERE used_at IS NULL;
CREATE INDEX IF NOT EXISTS mfa_challenges_user ON mfa_challenges(user_id);

REVOKE ALL ON account_security_events FROM PUBLIC, hms_app;
GRANT INSERT ON account_security_events TO hms_app;
REVOKE SELECT ON SEQUENCE account_security_events_id_seq FROM hms_app;
GRANT USAGE ON SEQUENCE account_security_events_id_seq TO hms_app;

COMMIT;
