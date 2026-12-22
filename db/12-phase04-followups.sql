-- Phase 04 follow-ups: guest hotel scope, membership display name, richer audit.

ALTER TABLE guests
  ADD COLUMN IF NOT EXISTS hotel_id uuid;

DO $$ BEGIN
  ALTER TABLE guests
    ADD CONSTRAINT guests_hotel_fk
    FOREIGN KEY (tenant_id, hotel_id) REFERENCES hotels(tenant_id, id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

UPDATE guests g
SET hotel_id = src.hotel_id
FROM (
  SELECT DISTINCT ON (r.guest_id) r.guest_id, r.hotel_id
  FROM reservations r
  ORDER BY r.guest_id, r.created_at
) src
WHERE g.hotel_id IS NULL AND g.id = src.guest_id;

ALTER TABLE memberships
  ADD COLUMN IF NOT EXISTS display_name text NOT NULL DEFAULT '';

UPDATE memberships m
SET display_name = u.name
FROM users u
WHERE u.id = m.user_id AND m.display_name = '';

ALTER TABLE audit_logs
  ADD COLUMN IF NOT EXISTS hotel_id uuid,
  ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS detail jsonb NOT NULL DEFAULT '{}'::jsonb;
