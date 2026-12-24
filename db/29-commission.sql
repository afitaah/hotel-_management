-- Run once per Phase 3 site with psql -1 -v ON_ERROR_STOP=1 -v site=...
SET LOCAL lock_timeout='3s';
SELECT :'site' AS app_schema WHERE :'site' IN ('public','somalia') OR :'site' ~ '^site_[a-z]{2}$'
\gset
SET LOCAL search_path TO :"app_schema", pg_catalog;
SELECT current_schema()=:'app_schema' AND EXISTS (
 SELECT FROM pg_tables WHERE schemaname=:'app_schema' AND tablename='invoice_events'
) AS valid_site
\gset
\if :valid_site
\ir commission.inc
\else
DO $$ BEGIN RAISE EXCEPTION 'Check target schema and Phase 3 migration'; END $$;
\endif
