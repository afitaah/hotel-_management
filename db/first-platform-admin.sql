-- Run once per country as the owner. Never put the password in a command line.
\set ON_ERROR_STOP on
\getenv site HMS_COUNTRY
\getenv email HMS_ADMIN_EMAIL
\getenv secret HMS_ADMIN_INITIAL
BEGIN;
SELECT :'site' IN ('ET','SO') AND octet_length(:'secret') BETWEEN 24 AND 72
 AND :'email' ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
 AND :'email' !~* '\.(local|test|invalid|example)$' AS valid \gset
\if :valid
SELECT country AS selected_country FROM control.platforms
 WHERE country=:'site' AND db_schema IS NOT NULL FOR UPDATE \gset
SELECT control.admins(:'site')='[]'::jsonb AS empty_site \gset
\if :empty_site
SELECT control.add_admin(:'site','Platform administrator',lower(:'email'),
 public.crypt(:'secret',public.gen_salt('bf',12)));
\else
DO $$ BEGIN RAISE EXCEPTION 'An administrator already exists. Use private Super Admin.'; END $$;
\endif
\else
DO $$ BEGIN RAISE EXCEPTION 'Supply country, real email and a unique 24-72 byte password'; END $$;
\endif
COMMIT;
