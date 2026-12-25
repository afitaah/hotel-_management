-- Run once per upgraded Phase 5 site with psql -1 -v ON_ERROR_STOP=1 -v site=...
SET LOCAL lock_timeout='3s';
SELECT :'site' AS app_schema,
 CASE WHEN :'site' IN ('public','site_et') THEN 'hms_app' WHEN :'site'='somalia' THEN 'hms_so'
 ELSE 'hms_' || right(:'site',2) END AS app_role
 WHERE :'site' IN ('public','somalia') OR :'site' ~ '^site_[a-z]{2}$'
\gset
SET LOCAL search_path TO :"app_schema",pg_catalog;
SELECT reminders FROM invoice_pilots LIMIT 0;
\ir billing-access.inc
