package housekeeping

// SQL statements for this domain. Parameters are bound through pgx.
const sqlPostRoomReadyUpdate = `UPDATE rooms SET housekeeping='CLEAN' WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3 AND housekeeping='DIRTY' AND NOT EXISTS(SELECT 1 FROM tenant_modules tm WHERE tm.tenant_id=$1 AND tm.module_code='HOUSEKEEPING' AND tm.enabled)`

const sqlPostRoomReadyUpdate2 = `UPDATE housekeeping_tasks SET status='DONE' WHERE tenant_id=$1 AND hotel_id=$2 AND room_id=$3 AND status<>'DONE'`

const sqlGetHousekeepingSelect = `SELECT k.id,r.number room,r.floor,k.status,k.created_at FROM housekeeping_tasks k JOIN rooms r ON r.id=k.room_id WHERE k.tenant_id=$1 AND k.hotel_id=$2 ORDER BY k.status='DONE',k.created_at DESC LIMIT 500`

const sqlPostHousekeepingUpdate = `UPDATE housekeeping_tasks SET status=$4 WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3 AND ((status='PENDING' AND $4='IN_PROGRESS') OR (status='IN_PROGRESS' AND $4='DONE')) RETURNING room_id::text`

const sqlPostHousekeepingUpdate2 = `UPDATE rooms SET housekeeping='CLEAN' WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3`
