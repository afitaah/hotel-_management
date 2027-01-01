\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL search_path TO :"app_schema";
\ir expense-edits.inc
COMMIT;
