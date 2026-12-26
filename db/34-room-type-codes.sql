-- Run once per hotel schema with psql -1 -v ON_ERROR_STOP=1 -v site=public
SET LOCAL lock_timeout='3s';
SELECT :'site' AS code_schema
 WHERE :'site' IN ('public','somalia') OR :'site' ~ '^site_[a-z]{2}$'
\gset
-- Existing types can be matched to the hotel's own Excel codes through Edit.
ALTER TABLE :"code_schema".room_types
 ADD COLUMN type_code text CHECK (type_code COLLATE "C" ~ '^[A-Z]{3}[0-9]{3}$'),
 ADD CONSTRAINT room_types_code_unique UNIQUE (tenant_id,hotel_id,type_code);
