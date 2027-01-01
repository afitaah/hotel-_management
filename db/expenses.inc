-- Apply as the schema owner with app_role set to this site's runtime role.
INSERT INTO permissions(code,module_code,title) VALUES
 ('expenses.view','PMS','Review hotel expenses'),
 ('expenses.create','PMS','Record paid expenses and add categories'),
 ('expenses.void','PMS','Void paid expenses')
 ON CONFLICT DO NOTHING;
INSERT INTO menus(code,parent_code,module_code,permission_code,title,route,icon,sort_order)
 VALUES('EXPENSES',NULL,'PMS','expenses.view','Expenses','/expenses','wallet',15)
 ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS hotel_expense_categories(
 tenant_id uuid NOT NULL, hotel_id uuid NOT NULL, name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 50),
 created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,hotel_id) REFERENCES hotels(tenant_id,id),
 PRIMARY KEY(tenant_id,hotel_id,name)
);
CREATE UNIQUE INDEX IF NOT EXISTS expense_category_name ON hotel_expense_categories(tenant_id,hotel_id,lower(name));
CREATE TABLE IF NOT EXISTS hotel_expenses(
 tenant_id uuid NOT NULL, hotel_id uuid NOT NULL, id uuid NOT NULL,
 business_date date NOT NULL, paid_date date NOT NULL, category text NOT NULL,
 amount numeric(14,2) NOT NULL CHECK(amount>0), currency char(3) NOT NULL,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 200),
 payee text NOT NULL CHECK(length(trim(payee)) BETWEEN 1 AND 100),
 method text NOT NULL CHECK(method IN ('Cash','EVC Plus','Mobile money','Bank transfer','Card')),
 payer uuid NOT NULL REFERENCES users(id), paid_by text NOT NULL,
 recorded_by uuid NOT NULL REFERENCES users(id), recorder text NOT NULL,
 receipt_no text NOT NULL DEFAULT '', receipt text NOT NULL DEFAULT '' CHECK(length(receipt)<=801000),
 created_at timestamptz NOT NULL DEFAULT now(),
 void_by uuid REFERENCES users(id), void_at timestamptz, void_reason text,
 CHECK((void_by IS NULL AND void_at IS NULL AND void_reason IS NULL) OR
 (void_by IS NOT NULL AND void_at IS NOT NULL AND void_reason IS NOT NULL AND length(trim(void_reason)) BETWEEN 1 AND 200)),
 FOREIGN KEY(tenant_id,hotel_id,category) REFERENCES hotel_expense_categories(tenant_id,hotel_id,name),
 PRIMARY KEY(tenant_id,hotel_id,id)
);
CREATE INDEX IF NOT EXISTS expense_period ON hotel_expenses(tenant_id,hotel_id,business_date DESC,created_at DESC);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['hotel_expenses','hotel_expense_categories'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I',t);
 EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid)',t);
 END LOOP;
END $$;
GRANT SELECT,INSERT ON hotel_expenses,hotel_expense_categories TO :"app_role";
GRANT UPDATE(void_by,void_at,void_reason) ON hotel_expenses TO :"app_role";
INSERT INTO role_permissions(tenant_id,role_id,permission_code)
 SELECT r.tenant_id,r.id,p.code FROM roles r CROSS JOIN permissions p
 WHERE p.code IN ('expenses.view','expenses.create','expenses.void')
 AND ((r.system_role AND r.code='HOTEL_OWNER') OR
 (r.code IN ('HOTEL_MANAGER','STAFF_HOTEL_MANAGER') AND p.code<>'expenses.void'))
 ON CONFLICT DO NOTHING;
