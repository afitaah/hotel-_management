BEGIN;
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS flexible boolean NOT NULL DEFAULT false;
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS checkout_on date;
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS checked_in_by uuid REFERENCES users(id);
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS checked_out_by uuid REFERENCES users(id);
ALTER TABLE stay_extensions ADD COLUMN IF NOT EXISTS automatic boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS stay_extensions_history ON stay_extensions(tenant_id,hotel_id,reservation_id,created_at);

-- Only recover dates where the old checkout event identifies the reservation unambiguously.
UPDATE reservations b SET checkout_on=(a.detail->'after'->>'checkout_date')::date, checked_out_by=a.user_id
FROM audit_logs a WHERE a.tenant_id=b.tenant_id AND a.hotel_id=b.hotel_id AND a.target=b.reference
 AND a.action IN ('check-out','mgmt:check-out') AND a.result='success'
 AND b.status='CHECKED_OUT' AND b.checkout_on IS NULL
 AND a.detail->'after'->>'checkout_date' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$';
COMMIT;
