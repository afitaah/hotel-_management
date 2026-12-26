-- Run once as database owner in one transaction (psql -X -1 -v ON_ERROR_STOP=1).
-- Reserve existing addresses without disabling or merging legacy accounts.
SET LOCAL lock_timeout='5s';
CREATE TABLE control.login_emails (
  email text CONSTRAINT login_email_unique PRIMARY KEY,
  holders integer NOT NULL CHECK (holders >= 0)
);
REVOKE ALL ON control.login_emails FROM PUBLIC, hms_app, hms_so, hms_control;

CREATE FUNCTION control.reserve_login_email() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  prior text;
  next_email text;
BEGIN
  IF TG_OP <> 'INSERT' THEN prior := lower(btrim(OLD.email)); END IF;
  IF TG_OP <> 'DELETE' THEN next_email := lower(btrim(NEW.email)); END IF;
  IF prior IS NOT DISTINCT FROM next_email THEN RETURN NULL; END IF;
  IF next_email IS NOT NULL THEN
    -- The unique index serializes competing signups in different schemas.
    INSERT INTO control.login_emails VALUES(next_email,1);
  END IF;
  IF prior IS NOT NULL THEN
    UPDATE control.login_emails SET holders=holders-1 WHERE email=prior;
    IF NOT FOUND THEN RAISE EXCEPTION 'Missing login email reservation'; END IF;
    DELETE FROM control.login_emails WHERE email=prior AND holders=0;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION control.reserve_login_email() FROM PUBLIC;

DO $$
DECLARE
  account_table regclass;
  account_tables regclass[];
BEGIN
  LOCK TABLE control.platforms IN SHARE MODE;
  SELECT array_agg(format('%I.users',db_schema)::regclass ORDER BY country)
    INTO account_tables FROM control.platforms WHERE db_schema IS NOT NULL;
  IF coalesce(cardinality(account_tables),0)=0 THEN RAISE EXCEPTION 'No bound sites'; END IF;
  account_tables := array_append(account_tables,'control.operators'::regclass);
  FOREACH account_table IN ARRAY account_tables LOOP
    EXECUTE format('LOCK TABLE %s IN SHARE ROW EXCLUSIVE MODE',account_table);
    EXECUTE format('INSERT INTO control.login_emails(email,holders)
      SELECT lower(btrim(email)),count(*) FROM %s GROUP BY lower(btrim(email))
      ON CONFLICT (email) DO UPDATE SET holders=control.login_emails.holders+excluded.holders',account_table);
    EXECUTE format('CREATE TRIGGER reserve_login_email AFTER INSERT OR UPDATE OF email OR DELETE ON %s
      FOR EACH ROW EXECUTE FUNCTION control.reserve_login_email()',account_table);
  END LOOP;
END $$;
