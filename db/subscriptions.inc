-- Country-local catalog. Each price has an immutable identity.
ALTER TABLE platform_capabilities
 DROP CONSTRAINT platform_capabilities_capability_check,
 ADD CONSTRAINT platform_capabilities_capability_check CHECK (capability IN (
 'tenants.manage','tenant_workspace.enter','tenant_config.manage',
 'tenant_operations.manage','access.delegate','audit.view','hotel_sales.view','subscriptions.manage'));

CREATE TABLE subscription_plans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 country text NOT NULL, currency text NOT NULL CHECK (currency IN ('ETB','USD')),
 name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
 amount numeric(14,2) NOT NULL CHECK (amount>0 AND amount<'Infinity'::numeric),
 created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX subscription_plan_names ON subscription_plans(country,currency,lower(name));

CREATE TABLE hotel_agreements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL, hotel_id uuid NOT NULL,
 plan_id uuid NOT NULL REFERENCES subscription_plans(id),
 payer text NOT NULL, property_name text NOT NULL, timezone text NOT NULL,
 starts date NOT NULL CHECK (extract(day FROM starts)=1),
 ends date NOT NULL CHECK (extract(day FROM ends)=1 AND ends>starts),
 stopped_from date CHECK (extract(day FROM stopped_from)=1 AND stopped_from>=starts AND stopped_from<ends),
 stopped_by uuid REFERENCES users(id), stopped_at timestamptz,
 acceptance text NOT NULL CHECK (length(trim(acceptance)) BETWEEN 3 AND 200),
 created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
 CHECK (num_nonnulls(stopped_from,stopped_by,stopped_at) IN (0,3)),
 UNIQUE (tenant_id,hotel_id,id),
 FOREIGN KEY (tenant_id,hotel_id) REFERENCES hotels(tenant_id,id),
 EXCLUDE USING gist (tenant_id WITH =, hotel_id WITH =, daterange(starts,coalesce(stopped_from,ends),'[)') WITH &&)
);

CREATE TABLE subscription_drafts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL, hotel_id uuid NOT NULL, agreement_id uuid NOT NULL,
 service_month date NOT NULL CHECK (extract(day FROM service_month)=1),
 payer text NOT NULL, property_name text NOT NULL, plan_name text NOT NULL,
 currency text NOT NULL, amount numeric(14,2) NOT NULL CHECK (amount>0),
 created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (tenant_id,hotel_id,service_month),
 FOREIGN KEY (tenant_id,hotel_id,agreement_id) REFERENCES hotel_agreements(tenant_id,hotel_id,id)
);
DO $$ DECLARE tbl text;
BEGIN
 FOREACH tbl IN ARRAY ARRAY['hotel_agreements','subscription_drafts'] LOOP
   EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
   EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = nullif(current_setting(''app.tenant_id'',true),'''')::uuid)',tbl);
 END LOOP;
END $$;
GRANT SELECT,INSERT ON subscription_plans,hotel_agreements,subscription_drafts TO :"app_role";
GRANT UPDATE(stopped_from,stopped_by,stopped_at) ON hotel_agreements TO :"app_role";
