BEGIN;

-- Historical SMTP and local reset messages shared the same kind.
-- Preserve their delivery metadata and remove the stored code-bearing bodies.
UPDATE mail_outbox
SET body=''
WHERE kind IN ('password_reset', 'password_reset_delivered') AND body<>'';

DO $$ BEGIN
  ALTER TABLE mail_outbox
    ADD CONSTRAINT mail_outbox_reset_metadata_only
    CHECK (kind NOT IN ('password_reset', 'password_reset_delivered') OR body='');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

COMMIT;
