-- Keep retired prices and their versions so stale previews can detect changes.
BEGIN;

ALTER TABLE rate_calendar
  ADD COLUMN IF NOT EXISTS version bigint NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS retired_at timestamptz;

ALTER TABLE rate_import_batches
  ADD COLUMN IF NOT EXISTS committed_by uuid REFERENCES users(id);

ALTER TABLE rate_price_history
  DROP CONSTRAINT IF EXISTS rate_price_history_source_check,
  ADD CONSTRAINT rate_price_history_source_check
    CHECK (source IN ('manual', 'schedule', 'import', 'retire'));

COMMIT;
