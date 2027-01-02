package housekeeping

// SQL statements for this domain. Parameters are bound through pgx.
const sqlPostRoomReadyUpdate = `UPDATE rooms SET housekeeping='CLEAN' WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3 AND housekeeping='DIRTY' AND NOT EXISTS(SELECT 1 FROM tenant_modules tm WHERE tm.tenant_id=$1 AND tm.module_code='HOUSEKEEPING' AND tm.enabled AND NOT EXISTS (SELECT 1 FROM hotels h WHERE h.tenant_id=$1 AND h.id=$2 AND coalesce(to_jsonb(h)->'disabled_modules','[]'::jsonb) ? tm.module_code))`

const sqlPostRoomReadyUpdate2 = `UPDATE housekeeping_tasks SET status='DONE' WHERE tenant_id=$1 AND hotel_id=$2 AND room_id=$3 AND status<>'DONE'`

const sqlGetHousekeepingSelect = `SELECT k.id,r.number room,r.floor,k.status,
 coalesce(k.assignee='staff:'||$4::text,false) assigned_to_me,
 coalesce(nullif(m.display_name,''),u.name,k.assignee) assignee,u.id assignee_id,k.created_at
 FROM housekeeping_tasks k JOIN rooms r ON r.id=k.room_id
 LEFT JOIN memberships m ON m.tenant_id=k.tenant_id AND k.assignee='staff:'||m.user_id::text
 LEFT JOIN users u ON u.id=m.user_id
 WHERE k.tenant_id=$1 AND k.hotel_id=$2 AND ($3='' OR k.assignee='staff:'||$3) ORDER BY k.status='DONE',k.created_at DESC LIMIT 500`

// A stale screen must not overwrite another employee's assignment. Older
// callers omit the snapshot but still have to follow the task lifecycle.
const sqlPostHousekeepingUpdate = `UPDATE housekeeping_tasks
 SET status=$4,assignee=CASE WHEN $5='' THEN assignee ELSE $5 END
 WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3
 AND ($6='' OR (status=$6 AND coalesce(assignee,'')=$7))
 AND ((status='PENDING' AND $4='IN_PROGRESS')
   OR (status='IN_PROGRESS' AND $4='DONE')
   OR (status IN ('PENDING','IN_PROGRESS') AND status=$4 AND $5<>''))
 RETURNING room_id::text`

const sqlPostHousekeepingUpdate2 = `UPDATE rooms SET housekeeping='CLEAN' WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3`

const sqlGetStaffSelect = `SELECT u.id,u.id=$3 AS is_me,coalesce(nullif(m.display_name,''),u.name) AS name
 FROM memberships m JOIN users u ON u.id=m.user_id
 WHERE m.tenant_id=$1 AND m.active AND u.active
 AND EXISTS (SELECT 1 FROM assignments a WHERE a.tenant_id=m.tenant_id AND a.user_id=m.user_id
   AND (a.hotel_id IS NULL OR a.hotel_id=$2))
 ORDER BY name,u.id`
