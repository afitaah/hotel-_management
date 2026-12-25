-- Apply per site with psql -1 -v ON_ERROR_STOP=1 -v site=public
SET LOCAL lock_timeout='3s';
SELECT :'site' AS app_schema
 WHERE :'site' IN ('public','somalia') OR :'site' ~ '^site_[a-z]{2}$'
\gset
ALTER TABLE :"app_schema".hotels ADD COLUMN IF NOT EXISTS disabled_modules text[] NOT NULL DEFAULT '{}';
