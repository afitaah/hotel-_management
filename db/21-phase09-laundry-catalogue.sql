BEGIN;

CREATE TABLE IF NOT EXISTS laundry_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  hotel_id uuid NOT NULL,
  code text NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,23}$'),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  unit text NOT NULL CHECK (unit IN ('ITEM','KG','LOAD')),
  price numeric(14,2) NOT NULL CHECK (price >= 0),
  active boolean NOT NULL DEFAULT true,
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
  FOREIGN KEY (tenant_id,hotel_id) REFERENCES hotels(tenant_id,id),
  UNIQUE (tenant_id,hotel_id,code)
);

ALTER TABLE laundry_services ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON laundry_services;
CREATE POLICY tenant_isolation ON laundry_services
  USING (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid);

GRANT SELECT, INSERT ON laundry_services TO hms_app;
GRANT UPDATE (name,unit,price,active,version) ON laundry_services TO hms_app;

INSERT INTO modules(code,title,core,ready)
VALUES ('LAUNDRY','Laundry',false,true)
ON CONFLICT (code) DO NOTHING;

INSERT INTO module_dependencies(module_code,depends_on)
VALUES ('LAUNDRY','PMS')
ON CONFLICT DO NOTHING;

INSERT INTO permissions(code,module_code,title) VALUES
  ('laundry.view','LAUNDRY','View laundry services'),
  ('laundry.create','LAUNDRY','Create laundry services'),
  ('laundry.update','LAUNDRY','Edit laundry services'),
  ('laundry.deactivate','LAUNDRY','Retire and restore laundry services')
ON CONFLICT (code) DO NOTHING;

INSERT INTO menus(code,parent_code,module_code,permission_code,title,route,icon,sort_order)
VALUES ('LAUNDRY',NULL,'LAUNDRY','laundry.view','Laundry','/laundry','clean',45)
ON CONFLICT (code) DO NOTHING;

INSERT INTO tenant_modules(tenant_id,module_code,enabled,entitled)
SELECT id,'LAUNDRY',false,false FROM tenants
ON CONFLICT (tenant_id,module_code) DO NOTHING;

COMMIT;
