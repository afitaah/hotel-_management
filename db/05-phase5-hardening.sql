-- Phase 5 hardening: per-night rates, mail outbox, TOTP MFA, smoke marker.
CREATE TABLE IF NOT EXISTS reservation_night_rates(
  tenant_id uuid NOT NULL,
  hotel_id uuid NOT NULL,
  reservation_id uuid NOT NULL,
  stay_date date NOT NULL,
  rate numeric(14,2) NOT NULL CHECK(rate >= 0),
  PRIMARY KEY(tenant_id, hotel_id, reservation_id, stay_date),
  FOREIGN KEY(tenant_id, hotel_id, reservation_id) REFERENCES reservations(tenant_id, hotel_id, id) ON DELETE CASCADE
);

DO $$ BEGIN
  ALTER TABLE reservation_night_rates ENABLE ROW LEVEL SECURITY;
EXCEPTION WHEN others THEN NULL;
END $$;
DO $$ BEGIN
  CREATE POLICY tenant_isolation ON reservation_night_rates
    USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

GRANT SELECT, INSERT ON reservation_night_rates TO hms_app;

INSERT INTO permissions(code, module_code, title)
VALUES ('reservations.rate_override', 'PMS', 'Override reservation nightly rates')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions(tenant_id, role_id, permission_code)
SELECT r.tenant_id, r.id, 'reservations.rate_override'
FROM roles r
WHERE r.system_role
ON CONFLICT DO NOTHING;

-- Backfill first-night snapshots for existing open stays missing rows.
INSERT INTO reservation_night_rates(tenant_id, hotel_id, reservation_id, stay_date, rate)
SELECT b.tenant_id, b.hotel_id, b.id, d::date, b.nightly_rate
FROM reservations b
CROSS JOIN LATERAL generate_series(b.arrival, b.departure - 1, interval '1 day') d
WHERE b.status IN ('CONFIRMED', 'CHECKED_IN')
  AND b.nightly_rate >= 0
ON CONFLICT DO NOTHING;

ALTER TABLE tenants ADD COLUMN IF NOT EXISTS smoke_test boolean NOT NULL DEFAULT false;
UPDATE tenants SET smoke_test = true WHERE code LIKE 'SMOKE\_%' ESCAPE '\' AND NOT smoke_test;

CREATE TABLE IF NOT EXISTS mail_outbox(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  to_email text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  kind text NOT NULL DEFAULT 'password_reset',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mail_outbox_email ON mail_outbox(to_email, created_at DESC);
GRANT SELECT, INSERT ON mail_outbox TO hms_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO hms_app;

ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_secret text NOT NULL DEFAULT '';
