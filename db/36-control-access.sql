-- Apply once on installations with the private control portal.
CREATE OR REPLACE FUNCTION control.admin_status(code text,uid uuid,enabled boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE site name; mail text; remaining int;
BEGIN
 SELECT db_schema INTO STRICT site FROM control.platforms WHERE country=code AND db_schema IS NOT NULL FOR UPDATE;
 EXECUTE format('UPDATE %I.users SET active=$2 WHERE id=$1 AND platform_admin AND active<>$2 RETURNING email',site)
 INTO STRICT mail USING uid,enabled;
 IF NOT enabled THEN
   EXECUTE format('SELECT count(*) FROM %I.users WHERE active AND platform_admin',site) INTO remaining;
   IF remaining=0 THEN RAISE EXCEPTION 'Last active administrator' USING ERRCODE='P0002'; END IF;
   EXECUTE format('DELETE FROM %I.sessions WHERE user_id=$1',site) USING uid;
   EXECUTE format('DELETE FROM %I.mfa_challenges WHERE user_id=$1',site) USING uid;
 END IF;
 RETURN mail;
END $$;
