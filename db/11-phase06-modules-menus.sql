-- Phase 06: entitlement separate from activation; module dependencies; optional tenant menu parent override.

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid='tenant_modules'::regclass
      AND attname='entitled' AND NOT attisdropped
  ) THEN
    ALTER TABLE tenant_modules ADD COLUMN entitled boolean NOT NULL DEFAULT false;
    UPDATE tenant_modules tm SET entitled=tm.enabled OR m.core
      FROM modules m WHERE m.code=tm.module_code;
  END IF;

  IF to_regclass('module_dependencies') IS NULL THEN
    CREATE TABLE module_dependencies (
      module_code text NOT NULL REFERENCES modules(code),
      depends_on text NOT NULL REFERENCES modules(code),
      PRIMARY KEY (module_code, depends_on),
      CHECK (module_code <> depends_on)
    );
    INSERT INTO module_dependencies(module_code, depends_on) VALUES
      ('HOUSEKEEPING', 'PMS'), ('POS', 'PMS'), ('INVENTORY', 'PMS'),
      ('EVENTS', 'PMS'), ('MAINTENANCE', 'PMS'), ('ONLINE', 'PMS'), ('FINANCE', 'BILLING');
  END IF;
END $$;

ALTER TABLE tenant_menus
  ADD COLUMN IF NOT EXISTS parent_code text REFERENCES menus(code);

GRANT SELECT ON module_dependencies TO hms_app;
