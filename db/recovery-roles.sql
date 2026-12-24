-- Use a fresh isolated PostgreSQL cluster. Role collisions abort the transaction.
DO $$ BEGIN
 IF current_database() IN ('postgres','template0','template1') OR EXISTS (
   SELECT FROM pg_namespace WHERE nspname NOT IN ('public','information_schema') AND nspname !~ '^pg_'
 ) OR EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p','v','m','S','f'))
 THEN RAISE EXCEPTION 'Recovery requires an empty database'; END IF;
END $$;
CREATE ROLE hms_app NOLOGIN;
CREATE ROLE hms_so NOLOGIN;
CREATE ROLE hms_control NOLOGIN;
