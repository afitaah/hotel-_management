BEGIN;
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS occupants integer NOT NULL DEFAULT 1 CHECK (occupants > 0);
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS daily_review boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS stay_extensions (
  tenant_id uuid NOT NULL, hotel_id uuid NOT NULL, reservation_id uuid NOT NULL,
  request_id uuid NOT NULL, actor uuid NOT NULL REFERENCES users(id),
  previous_departure date NOT NULL, departure date NOT NULL CHECK (departure > previous_departure),
  quote jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,hotel_id,request_id),
  FOREIGN KEY (tenant_id,hotel_id,reservation_id) REFERENCES reservations(tenant_id,hotel_id,id)
);
ALTER TABLE stay_extensions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON stay_extensions;
CREATE POLICY tenant_isolation ON stay_extensions
  USING (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid);
GRANT SELECT,INSERT ON stay_extensions TO hms_app;
INSERT INTO permissions(code,module_code,title) VALUES ('stays.extend','PMS','Extend checked-in stays') ON CONFLICT DO NOTHING;
-- Only existing standard roles already trusted to check guests in and out.
INSERT INTO role_permissions(tenant_id,role_id,permission_code)
SELECT r.tenant_id,r.id,'stays.extend' FROM roles r JOIN role_permissions rp
 ON rp.tenant_id=r.tenant_id AND rp.role_id=r.id
WHERE r.code IN ('HOTEL_OWNER','HOTEL_MANAGER','RECEPTIONIST','FRONT_DESK')
 AND rp.permission_code IN ('stays.check_in','stays.check_out')
GROUP BY r.tenant_id,r.id HAVING count(*)=2 ON CONFLICT DO NOTHING;
COMMIT;
