ALTER TABLE platform_capabilities DROP CONSTRAINT platform_capabilities_capability_check,
 ADD CONSTRAINT platform_capabilities_capability_check CHECK (capability IN (
 'tenants.manage','tenant_workspace.enter','tenant_config.manage','tenant_operations.manage',
 'access.delegate','audit.view','hotel_sales.view','subscriptions.manage',
 'invoices.view','invoices.issue','invoices.collect','invoices.approve'));

-- Empty by default. Only the schema owner can configure the issuer.
CREATE TABLE invoice_settings (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 issuer text NOT NULL CHECK(length(trim(issuer)) BETWEEN 1 AND 200),
 tax_percent numeric(5,2) NOT NULL CHECK(tax_percent BETWEEN 0 AND 100),
 due_days integer NOT NULL CHECK(due_days BETWEEN 0 AND 365),
 enabled boolean NOT NULL DEFAULT false
);
ALTER TABLE subscription_drafts ADD UNIQUE(tenant_id,hotel_id,id);
CREATE TABLE invoice_pilots (
 tenant_id uuid NOT NULL, hotel_id uuid NOT NULL,
 PRIMARY KEY(tenant_id,hotel_id),
 FOREIGN KEY(tenant_id,hotel_id) REFERENCES hotels(tenant_id,id)
);
ALTER TABLE invoice_pilots ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON invoice_pilots USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid);
GRANT SELECT ON invoice_pilots TO :"app_role";
CREATE TABLE invoice_events (
 number bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 tenant_id uuid NOT NULL, hotel_id uuid NOT NULL, draft_id uuid NOT NULL,
 actor uuid NOT NULL REFERENCES users(id), request_id uuid NOT NULL, fingerprint text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('issue','payment','credit_request','reverse_request',
  'credit','reverse','reject','dispute','resolve')),
 amount numeric(16,2) NOT NULL DEFAULT 0 CHECK(amount>=0 AND amount<'Infinity'::numeric),
 method text CHECK(method IN ('CASH','BANK','MOBILE_MANUAL')),
 reference text NOT NULL DEFAULT '', reason text NOT NULL DEFAULT '',
 target bigint, issuer text, tax_percent numeric(5,2), tax numeric(16,2), due_date date,
 posted date NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(tenant_id,hotel_id,draft_id) REFERENCES subscription_drafts(tenant_id,hotel_id,id),
 UNIQUE(tenant_id,request_id), UNIQUE(tenant_id,hotel_id,draft_id,number),
 FOREIGN KEY(tenant_id,hotel_id,draft_id,target) REFERENCES invoice_events(tenant_id,hotel_id,draft_id,number),
 CHECK((kind='issue')=(issuer IS NOT NULL AND tax IS NOT NULL AND due_date IS NOT NULL AND tax_percent IS NOT NULL)),
 CHECK((kind='payment')=(method IS NOT NULL)),
 CHECK((kind IN ('reverse_request','credit','reverse','reject'))=(target IS NOT NULL)),
 CHECK((kind IN ('issue','payment','credit_request','reverse_request','credit','reverse'))=(amount>0))
);
CREATE UNIQUE INDEX invoice_once ON invoice_events(tenant_id,draft_id) WHERE kind='issue';
CREATE UNIQUE INDEX invoice_decision_once ON invoice_events(tenant_id,target) WHERE kind IN ('credit','reverse','reject');
CREATE UNIQUE INDEX invoice_bank_reference ON invoice_events(tenant_id,method,lower(reference))
 WHERE kind='payment' AND method<>'CASH' AND reference<>'';
ALTER TABLE invoice_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON invoice_events USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid);

CREATE VIEW invoice_balances WITH (security_invoker=true) AS
 SELECT d.tenant_id,d.hotel_id,d.id,d.property_name,d.payer,d.plan_name,d.currency,
 to_char(d.service_month,'YYYY-MM') AS month,d.amount AS subtotal,
 (now() AT TIME ZONE a.timezone)::date AS today,
 i.number,i.issuer,i.posted AS issued,i.tax_percent,i.tax,i.due_date,i.amount AS total,
 e.paid,e.credited,i.amount-e.paid-e.credited AS balance,e.version,e.disputed
 FROM subscription_drafts d JOIN hotel_agreements a ON a.id=d.agreement_id AND a.tenant_id=d.tenant_id
 LEFT JOIN invoice_events i ON i.tenant_id=d.tenant_id AND i.draft_id=d.id AND i.kind='issue'
 CROSS JOIN LATERAL (
   SELECT coalesce(sum(CASE WHEN kind='payment' THEN amount WHEN kind='reverse' THEN -amount ELSE 0 END),0) paid,
    coalesce(sum(amount) FILTER(WHERE kind='credit'),0) credited,coalesce(max(number),0) AS version,
    count(*) FILTER(WHERE kind='dispute')>count(*) FILTER(WHERE kind='resolve') AS disputed
   FROM invoice_events WHERE tenant_id=d.tenant_id AND hotel_id=d.hotel_id AND draft_id=d.id
 ) e;
GRANT SELECT ON invoice_settings,invoice_balances,invoice_events TO :"app_role";
GRANT INSERT ON invoice_events TO :"app_role";
GRANT USAGE ON SEQUENCE invoice_events_number_seq TO :"app_role";
