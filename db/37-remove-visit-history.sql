-- psql -X -1 -v ON_ERROR_STOP=1 -v site=public (or somalia / site_et / site_so)
SET LOCAL lock_timeout='4s';
SELECT :'site' AS schema_name WHERE :'site' IN ('public','somalia') OR :'site' ~ '^site_[a-z]{2}$'
\gset
-- After all API processes use login-scoped access. Run as schema owner with a verified backup.
SET LOCAL row_security=off;
SELECT managed_hotel FROM :"schema_name".sessions LIMIT 0;
LOCK TABLE :"schema_name".management_sessions, :"schema_name".audit_logs IN SHARE ROW EXCLUSIVE MODE;
SELECT count(*)=:'expected_sessions'::bigint AND
 (SELECT count(*) FROM :"schema_name".audit_logs WHERE mode='platform_management'
  AND action IN ('management.enter','management.exit') AND result='success')=:'expected_visits'::bigint
 AND NOT EXISTS (SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='control' AND p.proname='admin_status' AND p.prosrc LIKE '%management_sessions%')
 AS verified FROM :"schema_name".management_sessions
\gset
\if :verified
DELETE FROM :"schema_name".audit_logs WHERE mode='platform_management'
 AND action IN ('management.enter','management.exit') AND result='success';
DROP TABLE :"schema_name".management_sessions RESTRICT;
\else
DO $$ BEGIN RAISE EXCEPTION 'Check visit counts and control upgrade before cleanup'; END $$;
\endif
