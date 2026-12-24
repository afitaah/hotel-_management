-- Existing Phase 4 sites only. Run with psql -1 -v ON_ERROR_STOP=1 -v site=...
SET LOCAL lock_timeout='3s';
SELECT :'site' AS app_schema WHERE :'site' IN ('public','somalia') OR :'site' ~ '^site_[a-z]{2}$'
\gset
ALTER TABLE :"app_schema".invoice_pilots ADD COLUMN reminders boolean NOT NULL DEFAULT false;
