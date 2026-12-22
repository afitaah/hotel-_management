-- Preserve existing custom parents while allowing an explicit top-level choice.
ALTER TABLE tenant_menus
  ADD COLUMN IF NOT EXISTS parent_overridden boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS icon text,
  ADD COLUMN IF NOT EXISTS translations jsonb NOT NULL DEFAULT '{}'::jsonb;

UPDATE tenant_menus SET parent_overridden=true WHERE parent_code IS NOT NULL AND NOT parent_overridden;

GRANT UPDATE (title) ON modules TO hms_app;
GRANT INSERT, DELETE ON module_dependencies TO hms_app;
