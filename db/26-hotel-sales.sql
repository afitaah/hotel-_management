-- Run as owner in one transaction, with psql -v site=<one schema>.
-- No existing user receives financial permissions from this upgrade.
SET LOCAL search_path TO :"site", pg_catalog;
DO $$
BEGIN
  IF current_schema() NOT IN ('public','somalia','site_et','site_so') THEN
    RAISE EXCEPTION 'Unknown hotel schema';
  END IF;
END $$;
ALTER TABLE :"site".platform_capabilities
  DROP CONSTRAINT platform_capabilities_capability_check,
  ADD CONSTRAINT platform_capabilities_capability_check CHECK (capability IN (
    'tenants.manage','tenant_workspace.enter','tenant_config.manage',
    'tenant_operations.manage','access.delegate','audit.view','hotel_sales.view'
  ));
