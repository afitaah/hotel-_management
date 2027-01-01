\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path TO :"app_schema";
\ir finance-permissions.inc
COMMIT;
