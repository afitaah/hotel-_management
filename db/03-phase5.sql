-- Phase 5 incremental upgrades for existing databases.
ALTER TABLE guests ADD COLUMN IF NOT EXISTS id_type text NOT NULL DEFAULT '';
ALTER TABLE guests ADD COLUMN IF NOT EXISTS id_number text NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS guests_id_number_uq
  ON guests(tenant_id, lower(id_number))
  WHERE id_number <> '';

ALTER TABLE hotels ADD COLUMN IF NOT EXISTS tax_rate numeric(5,2) NOT NULL DEFAULT 15.00;
DO $$ BEGIN
  ALTER TABLE hotels ADD CONSTRAINT hotels_tax_rate_check CHECK (tax_rate >= 0 AND tax_rate <= 100);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE housekeeping_tasks ADD COLUMN IF NOT EXISTS assignee text NOT NULL DEFAULT '';

ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_pin_hash text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS password_resets(
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);

CREATE TABLE IF NOT EXISTS mfa_challenges(
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_calendar(
  tenant_id uuid NOT NULL,
  hotel_id uuid NOT NULL,
  type_id uuid NOT NULL,
  stay_date date NOT NULL,
  rate numeric(14,2) NOT NULL CHECK(rate >= 0),
  PRIMARY KEY(tenant_id, hotel_id, type_id, stay_date),
  FOREIGN KEY(tenant_id, hotel_id, type_id) REFERENCES room_types(tenant_id, hotel_id, id)
);

DO $$ BEGIN
  ALTER TABLE rate_calendar ENABLE ROW LEVEL SECURITY;
EXCEPTION WHEN others THEN NULL;
END $$;
DO $$ BEGIN
  CREATE POLICY tenant_isolation ON rate_calendar
    USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

GRANT SELECT, INSERT, UPDATE ON rate_calendar TO hms_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON password_resets, mfa_challenges TO hms_app;
GRANT UPDATE ON users TO hms_app;
