-- Phase 07: tariff history and validated bulk import batches.

INSERT INTO permissions(code, module_code, title) VALUES
  ('rates.import', 'PMS', 'Import tariffs')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS rate_price_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  hotel_id uuid NOT NULL,
  type_id uuid NOT NULL,
  stay_date date NOT NULL,
  old_rate numeric(14,2),
  new_rate numeric(14,2) NOT NULL CHECK (new_rate >= 0),
  reason text NOT NULL DEFAULT '',
  source text NOT NULL CHECK (source IN ('manual', 'schedule', 'import')),
  import_batch_id uuid,
  actor_user_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, hotel_id, type_id) REFERENCES room_types(tenant_id, hotel_id, id),
  FOREIGN KEY (tenant_id, hotel_id) REFERENCES hotels(tenant_id, id)
);
CREATE INDEX IF NOT EXISTS rate_price_history_hotel_created
  ON rate_price_history (tenant_id, hotel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS rate_price_history_type_date
  ON rate_price_history (tenant_id, hotel_id, type_id, stay_date, created_at DESC);

CREATE TABLE IF NOT EXISTS rate_import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  hotel_id uuid NOT NULL,
  filename text NOT NULL DEFAULT '',
  content_hash text NOT NULL,
  status text NOT NULL CHECK (status IN ('preview', 'committed', 'cancelled')),
  reason text NOT NULL DEFAULT '',
  row_count int NOT NULL DEFAULT 0,
  create_count int NOT NULL DEFAULT 0,
  update_count int NOT NULL DEFAULT 0,
  unchanged_count int NOT NULL DEFAULT 0,
  error_count int NOT NULL DEFAULT 0,
  preview_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  error_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  actor_user_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  committed_at timestamptz,
  FOREIGN KEY (tenant_id, hotel_id) REFERENCES hotels(tenant_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS rate_import_batches_committed_hash_uq
  ON rate_import_batches (tenant_id, hotel_id, content_hash)
  WHERE status = 'committed';
CREATE INDEX IF NOT EXISTS rate_import_batches_hotel_created
  ON rate_import_batches (tenant_id, hotel_id, created_at DESC);

ALTER TABLE rate_price_history
  DROP CONSTRAINT IF EXISTS rate_price_history_import_batch_id_fkey;
ALTER TABLE rate_price_history
  ADD CONSTRAINT rate_price_history_import_batch_id_fkey
  FOREIGN KEY (import_batch_id) REFERENCES rate_import_batches(id);

DO $$ BEGIN
  ALTER TABLE rate_price_history ENABLE ROW LEVEL SECURITY;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  CREATE POLICY tenant_isolation ON rate_price_history
    USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE rate_import_batches ENABLE ROW LEVEL SECURITY;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  CREATE POLICY tenant_isolation ON rate_import_batches
    USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

GRANT SELECT, INSERT ON rate_price_history TO hms_app;
GRANT SELECT, INSERT, UPDATE ON rate_import_batches TO hms_app;
