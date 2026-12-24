-- Fresh dedicated database only. Never use the demo seed or local launchers here.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL password_encryption = 'scram-sha-256';
SET LOCAL search_path = public;
DO $$ BEGIN
 IF current_database() IN ('postgres','template0','template1') OR EXISTS (
   SELECT FROM pg_namespace WHERE nspname NOT IN ('public','information_schema') AND nspname !~ '^pg_'
 ) OR EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p','v','m','S','f'))
 THEN RAISE EXCEPTION 'A dedicated empty database is required'; END IF;
END $$;
\getenv et_password HMS_ET_DB_PASSWORD
\getenv so_password HMS_SO_DB_PASSWORD
\getenv control_key HMS_CONTROL_KEY
\getenv initial_secret HMS_CONTROL_INITIAL
\getenv operator_email HMS_CONTROL_EMAIL
-- Abort before creating anything if a credential is missing, short or reused.
SELECT count(DISTINCT secret)=4 AND min(octet_length(secret))>=24
 AND octet_length(:'initial_secret')<=72
 AND :'operator_email' ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
 AND :'operator_email' !~* '\.(local|test|invalid|example)$' AS valid
FROM (VALUES (:'et_password'),(:'so_password'),(:'control_key'),(:'initial_secret')) v(secret) \gset
\if :valid
\else
DO $$ BEGIN RAISE EXCEPTION 'Provide a real operator email and four distinct strong credentials'; END $$;
\endif
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;
\set production_bootstrap true
CREATE SCHEMA site_et;
REVOKE ALL ON SCHEMA site_et FROM PUBLIC;
\set app_schema site_et
\set app_role hms_app
\set hms_app_password :et_password
\ir 01-schema.sql
ALTER TABLE site_et.tenants ADD CONSTRAINT country_et CHECK(country='ET');
CREATE SCHEMA site_so;
REVOKE ALL ON SCHEMA site_so FROM PUBLIC;
\set app_schema site_so
\set app_role hms_so
\set hms_app_password :so_password
\ir 01-schema.sql
ALTER TABLE site_so.tenants ADD CONSTRAINT country_so CHECK(country='SO');
SET LOCAL search_path = public;
\ir 25-control.sql
\ir production-access.sql
\ir production-check.sql
COMMIT;
