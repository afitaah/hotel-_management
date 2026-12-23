-- app_schema, app_role, site_code and HMS_APP_PASSWORD come from the local launcher.
-- The database owner runs this once in a single transaction, outside the web server.
LOCK TABLE control.platforms IN SHARE ROW EXCLUSIVE MODE;
SELECT country AS pending FROM control.platforms WHERE country=:'site_code' AND db_schema IS NULL \gset
CREATE SCHEMA :"app_schema";
REVOKE ALL ON SCHEMA :"app_schema" FROM PUBLIC;
\ir 01-schema.sql
ALTER ROLE :"app_role" IN DATABASE :"DBNAME" SET search_path TO :"app_schema", public;
ALTER TABLE tenants ADD CONSTRAINT local_country CHECK (country=:'site_code');
SELECT control.bind_site(:'site_code',:'app_schema',:'app_role',
 (SELECT greatest(5200,max(web_port)+1) FROM control.platforms),
 (SELECT greatest(8200,max(api_port)+1) FROM control.platforms));
