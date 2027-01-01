-- Catalog only. No existing staff, role or grant changes.
INSERT INTO permissions(code,module_code,title) VALUES
 ('expenses.edit','PMS','Edit expenses'),
 ('expenses.rename','PMS','Rename expense categories'),
 ('reports.financial.view','BILLING','View financial reports'),
 ('reports.financial.export','BILLING','Export financial reports')
ON CONFLICT (code) DO NOTHING;
