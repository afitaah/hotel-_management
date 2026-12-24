-- Old browser credentials must not become valid again after rollback.
DELETE FROM control.sessions;
DO $$ DECLARE site name; BEGIN
 FOR site IN SELECT db_schema FROM control.platforms WHERE db_schema IS NOT NULL LOOP
   EXECUTE format('DELETE FROM %I.sessions',site);
   EXECUTE format('DELETE FROM %I.mfa_challenges',site);
   EXECUTE format('DELETE FROM %I.password_resets',site);
   EXECUTE format('UPDATE %I.management_sessions SET revoked_at=now() WHERE revoked_at IS NULL',site);
 END LOOP;
END $$;
