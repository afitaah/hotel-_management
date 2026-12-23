-- Run in a single transaction with psql -v legacy_country=ET after verifying
-- all existing businesses are in that country. For mixed installations replace
-- the UPDATE with a reviewed mapping by tenant ID before applying.
ALTER TABLE tenants ADD COLUMN country text CHECK (country ~ '^[A-Z]{2}$');
UPDATE tenants SET country = :'legacy_country';
ALTER TABLE tenants ALTER COLUMN country SET NOT NULL,
  ALTER COLUMN currency DROP DEFAULT, ALTER COLUMN timezone DROP DEFAULT;
CREATE INDEX tenants_country_idx ON tenants(country,created_at);
ALTER TABLE users ADD COLUMN platform_country text CHECK (platform_country ~ '^[A-Z]{2}$');
ALTER TABLE hotels ALTER COLUMN tax_rate SET DEFAULT 0;
