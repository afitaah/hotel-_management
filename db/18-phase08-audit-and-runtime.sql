BEGIN;

-- Match the runtime privileges of a fresh installation.
GRANT UPDATE ON guests TO hms_app;

ALTER TABLE audit_logs
  ADD COLUMN IF NOT EXISTS reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS result text NOT NULL DEFAULT 'success',
  ADD COLUMN IF NOT EXISTS request_id text NOT NULL DEFAULT '';

COMMIT;
