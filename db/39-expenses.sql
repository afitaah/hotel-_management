-- psql -v app_schema=site_et -v app_role=<site runtime role> -f db/39-expenses.sql
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path TO :"app_schema";
\ir expenses.inc
COMMIT;
