package modules

// SQL statements for this domain. Parameters are bound through pgx.

const sqlModuleMeta = `SELECT m.code, m.title, m.core, m.ready,
  coalesce(tm.entitled,false) entitled,
  coalesce(tm.enabled,false) enabled
FROM modules m
LEFT JOIN tenant_modules tm ON tm.module_code=m.code AND tm.tenant_id=$1
WHERE m.code=$2`

const sqlMissingDeps = `SELECT m.title
FROM module_dependencies d
LEFT JOIN tenant_modules tm ON tm.tenant_id=$1 AND tm.module_code=d.depends_on AND tm.enabled AND tm.entitled
JOIN modules m ON m.code=d.depends_on
WHERE d.module_code=$2 AND (NOT m.ready OR tm.module_code IS NULL OR EXISTS (
 SELECT 1 FROM hotels h WHERE h.tenant_id=$1
 AND NOT (coalesce(to_jsonb(h)->'disabled_modules','[]'::jsonb) ? d.module_code)
 AND coalesce(to_jsonb(h)->'disabled_modules','[]'::jsonb) ? d.depends_on))
ORDER BY d.depends_on`

const sqlBlockingDependents = `SELECT m.title
FROM module_dependencies d
JOIN modules m ON m.code=d.module_code
JOIN tenant_modules tm ON tm.tenant_id=$1 AND tm.module_code=d.module_code AND tm.enabled
WHERE d.depends_on=$2
ORDER BY d.module_code`

const sqlPostModuleUpsert = `UPDATE tenant_modules
SET enabled=$3
WHERE tenant_id=$1 AND module_code=$2 AND entitled`

const sqlOpenHousekeepingTasks = `SELECT count(*)::int
FROM housekeeping_tasks
WHERE tenant_id=$1 AND ($2::uuid IS NULL OR hotel_id=$2) AND status <> 'DONE'`

const sqlModuleCurrentlyEnabled = `SELECT coalesce(enabled,false)
FROM tenant_modules
WHERE tenant_id=$1 AND module_code=$2`
