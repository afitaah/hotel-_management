-- A renamed built-in category keeps its original key so it is not offered twice.
ALTER TABLE hotel_expense_categories ADD COLUMN IF NOT EXISTS default_name text;
CREATE UNIQUE INDEX IF NOT EXISTS expense_default_key
 ON hotel_expense_categories(tenant_id,hotel_id,default_name);
DO $$
DECLARE fk record;
BEGIN
 SELECT conname,confupdtype INTO STRICT fk FROM pg_constraint
 WHERE conrelid='hotel_expenses'::regclass AND confrelid='hotel_expense_categories'::regclass AND contype='f';
 IF fk.confupdtype <> 'c' THEN
   EXECUTE format('ALTER TABLE hotel_expenses DROP CONSTRAINT %I',fk.conname);
   ALTER TABLE hotel_expenses ADD CONSTRAINT expense_category_fk
    FOREIGN KEY(tenant_id,hotel_id,category) REFERENCES hotel_expense_categories(tenant_id,hotel_id,name)
    ON UPDATE CASCADE;
 END IF;
END $$;
GRANT UPDATE(name,default_name) ON hotel_expense_categories TO :"app_role";
GRANT UPDATE(amount,paid_date,category,reason,payee,method,payer,paid_by,receipt_no,receipt)
 ON hotel_expenses TO :"app_role";
