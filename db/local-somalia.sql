-- Local bootstrap only. Run with psql -1 -v ON_ERROR_STOP=1 as the database owner.
-- CREATE SCHEMA and CREATE ROLE intentionally fail if either is already in use.
CREATE SCHEMA somalia;
REVOKE ALL ON SCHEMA somalia FROM PUBLIC;
\set app_schema somalia
\set app_role hms_so
\ir 01-schema.sql
ALTER ROLE hms_so IN DATABASE :"DBNAME" SET search_path TO somalia, public;
ALTER TABLE somalia.tenants ADD CONSTRAINT somalia_only CHECK (country='SO');

DO $$
BEGIN
  IF current_schema() <> 'somalia' OR to_regclass('somalia.stay_extensions') IS NULL OR
     has_schema_privilege('hms_app','somalia','USAGE') OR
     EXISTS (SELECT FROM pg_tables WHERE schemaname IN ('public','somalia') AND
       has_table_privilege(CASE WHEN schemaname='public' THEN 'hms_so' ELSE 'hms_app' END,
         format('%I.%I',schemaname,tablename),'SELECT,INSERT,UPDATE,DELETE')) OR
     EXISTS (SELECT FROM pg_constraint WHERE contype='f' AND connamespace='somalia'::regnamespace
       AND confrelid IN (SELECT oid FROM pg_class WHERE relnamespace='public'::regnamespace))
  THEN RAISE EXCEPTION 'Schema isolation check failed'; END IF;
END $$;

\getenv initial_password HMS_DEMO_PASSWORD
WITH admin AS (
  INSERT INTO somalia.users(email,name,password_hash,platform_admin)
  VALUES ('platform.so@demo.local','Platform administrator',crypt(:'initial_password',gen_salt('bf',12)),true)
  RETURNING id
)
INSERT INTO somalia.platform_capabilities(user_id,capability)
SELECT id,capability FROM admin CROSS JOIN (VALUES
 ('tenants.manage'), ('tenant_workspace.enter'), ('tenant_config.manage'),
 ('tenant_operations.manage'), ('access.delegate'), ('audit.view'), ('hotel_sales.view'), ('subscriptions.manage')
) grants(capability);
