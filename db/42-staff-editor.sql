\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path TO :"app_schema";
\ir staff-editor.inc
GRANT SELECT ON staff_editor_release TO :"app_role";
COMMIT;
