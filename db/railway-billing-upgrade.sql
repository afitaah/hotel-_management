-- Run once with psql -X -1 -v site=site_et (or site_so) after verifying a backup.
-- Existing production sites only. No new logins, staff grants or invoices.
\set ON_ERROR_STOP on
SELECT :'site' IN ('site_et','site_so') AND EXISTS (
 SELECT FROM pg_catalog.pg_constraint c JOIN pg_catalog.pg_namespace n ON n.oid=c.connamespace
 WHERE n.nspname=:'site' AND c.conname='country_'||right(:'site',2)
) AND to_regclass(format('%I.subscription_plans',:'site')) IS NULL AS eligible
\gset
\if :eligible
\ir 27-subscriptions.sql
\ir 28-invoices.sql
\ir 29-commission.sql
\ir 30-reminders.sql
\ir 31-billing-access.sql
\else
DO $$ BEGIN RAISE EXCEPTION 'Expected an existing production site before migration 27'; END $$;
\endif
