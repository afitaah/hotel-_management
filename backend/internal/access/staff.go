package access

import (
	"context"
	"github.com/jackc/pgx/v5"
)

// Staff authority is derived from assignments, never a client flag or role title.
// A protected company owner must also have the approved team administration
// assignment. A hotel manager works only in the selected assigned hotel.
func StaffAuthority(ctx context.Context, tx pgx.Tx, s Scope) (string, error) {
	if s.Mode != ModeMember || s.User.Platform {
		return "", nil
	}
	var level string
	err := tx.QueryRow(ctx, `WITH mine AS (
 SELECT r.id,r.code,r.system_role,a.hotel_id
 FROM assignments a JOIN roles r ON r.id=a.role_id AND r.tenant_id=a.tenant_id
 JOIN memberships m ON m.tenant_id=a.tenant_id AND m.user_id=a.user_id AND m.active
 WHERE a.tenant_id=$1 AND a.user_id=$2
 )
 SELECT CASE WHEN EXISTS(SELECT FROM mine WHERE system_role AND code='HOTEL_OWNER' AND hotel_id IS NULL)
 AND EXISTS(SELECT FROM mine a JOIN role_permissions p ON p.role_id=a.id AND p.tenant_id=$1
 WHERE p.permission_code IN ('members.create','roles.assign','roles.revoke','members.view')
 AND (a.hotel_id IS NULL OR EXISTS(SELECT FROM hotels h WHERE h.tenant_id=$1 AND h.id=a.hotel_id AND h.active))
 GROUP BY a.id HAVING count(distinct p.permission_code)=4)
 THEN 'owner'
 WHEN EXISTS(SELECT FROM mine WHERE code='HOTEL_MANAGER' AND (hotel_id=$3 OR hotel_id IS NULL)) THEN 'manager'
 ELSE '' END`, s.Tenant, s.User.ID, s.Hotel).Scan(&level)
	return level, err
}
