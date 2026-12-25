-- Each change is an immutable event. Absence means hidden.
CREATE TABLE billing_access_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 tenant_id uuid NOT NULL, hotel_id uuid NOT NULL, user_id uuid NOT NULL,
 level text NOT NULL CHECK(level IN ('hidden','view','manager')),
 contact_email text CHECK(length(contact_email) BETWEEN 3 AND 254),
 actor uuid REFERENCES users(id), reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 3 AND 200),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,hotel_id) REFERENCES hotels(tenant_id,id),
 FOREIGN KEY(tenant_id,user_id) REFERENCES memberships(tenant_id,user_id)
);
CREATE INDEX billing_access_lookup ON billing_access_events(tenant_id,hotel_id,user_id,id DESC);
ALTER TABLE billing_access_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON billing_access_events USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid);
GRANT SELECT,INSERT ON billing_access_events TO :"app_role";

-- Snapshot existing owner access only for branches present at migration.
INSERT INTO billing_access_events(tenant_id,hotel_id,user_id,level,reason)
 SELECT DISTINCT a.tenant_id,h.id,a.user_id,'manager','Existing owner access'
 FROM assignments a JOIN roles r ON r.tenant_id=a.tenant_id AND r.id=a.role_id
 JOIN hotels h ON h.tenant_id=a.tenant_id AND (a.hotel_id IS NULL OR a.hotel_id=h.id)
 JOIN tenants t ON t.id=a.tenant_id
 WHERE r.system_role AND r.code='HOTEL_OWNER' AND NOT t.smoke_test;

CREATE VIEW billing_members WITH (security_invoker=true) AS
 SELECT m.tenant_id,h.id hotel_id,m.user_id,coalesce(nullif(m.display_name,''),u.name) AS name,u.email,coalesce(e.contact_email,u.email) AS contact_email,
 coalesce(e.level,'hidden') AS level,coalesce(e.id,0)::text AS revision,e.reason,e.created_at
 FROM memberships m JOIN users u ON u.id=m.user_id JOIN hotels h ON h.tenant_id=m.tenant_id
 LEFT JOIN LATERAL (SELECT * FROM billing_access_events x WHERE x.tenant_id=m.tenant_id AND x.hotel_id=h.id
   AND x.user_id=m.user_id ORDER BY id DESC LIMIT 1) e ON true
 WHERE u.active AND NOT u.platform_admin AND m.active AND EXISTS(
 SELECT FROM assignments a JOIN role_permissions p ON p.tenant_id=a.tenant_id AND p.role_id=a.role_id
 WHERE a.tenant_id=m.tenant_id AND a.user_id=m.user_id AND (a.hotel_id IS NULL OR a.hotel_id=h.id)
 AND p.permission_code='dashboard.view');
GRANT SELECT ON billing_members TO :"app_role";

ALTER TABLE hotel_agreements
 ADD COLUMN coverage text NOT NULL DEFAULT 'hotel' CHECK(coverage IN ('hotel','selected','company')),
 ADD COLUMN group_id uuid,
 ADD COLUMN fixed_share numeric(14,2) CHECK(fixed_share>=0),
 ADD COLUMN grace_days integer NOT NULL DEFAULT 0 CHECK(grace_days BETWEEN 0 AND 90),
 ADD CONSTRAINT valid_coverage CHECK ((coverage='hotel' AND group_id IS NULL AND fixed_share IS NULL)
 OR (coverage<>'hotel' AND group_id IS NOT NULL AND fixed_share IS NOT NULL));
CREATE UNIQUE INDEX agreement_group_members ON hotel_agreements(tenant_id,group_id,hotel_id) WHERE group_id IS NOT NULL;
