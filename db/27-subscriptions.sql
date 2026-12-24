-- Upgrade one existing country only. Use psql -1 -v ON_ERROR_STOP=1 -v site=...
SET LOCAL lock_timeout='3s';
SELECT :'site' AS app_schema,
 CASE WHEN :'site' IN ('public','site_et') THEN 'hms_app'
      WHEN :'site'='somalia' THEN 'hms_so'
      ELSE 'hms_' || right(:'site',2) END AS app_role
 WHERE :'site' IN ('public','somalia') OR :'site' ~ '^site_[a-z]{2}$'
\gset
SET LOCAL search_path TO :"app_schema", public;
SELECT current_schema()=:'app_schema' AND EXISTS (
 SELECT FROM pg_tables WHERE schemaname=:'app_schema' AND tablename='platform_capabilities'
) AND has_schema_privilege(:'app_role',:'app_schema','USAGE') AS valid_site
\gset
\if :valid_site
\ir subscriptions.inc
\else
DO $$ BEGIN RAISE EXCEPTION 'Invalid site or runtime role'; END $$;
\endif
