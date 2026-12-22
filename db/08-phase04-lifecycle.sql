-- Phase 04: lifecycle columns and app grants for business management.

ALTER TABLE room_types ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;

GRANT UPDATE ON room_types TO hms_app;
GRANT UPDATE ON memberships TO hms_app;
