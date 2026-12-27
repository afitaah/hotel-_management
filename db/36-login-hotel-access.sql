-- psql -X -1 -v ON_ERROR_STOP=1 -v site=public (or somalia / site_et / site_so)
SET LOCAL lock_timeout='4s';
SELECT :'site' AS schema_name WHERE :'site' IN ('public','somalia') OR :'site' ~ '^site_[a-z]{2}$'
\gset
ALTER TABLE :"schema_name".sessions ADD COLUMN managed_tenant uuid, ADD COLUMN managed_hotel uuid, ADD COLUMN management_hash text, ADD COLUMN management_until timestamptz,
 ADD CONSTRAINT managed_scope_complete CHECK (num_nonnulls(managed_tenant,managed_hotel,management_hash,management_until) IN (0,4));
