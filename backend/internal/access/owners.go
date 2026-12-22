package access

import (
	"context"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/httpx"
)

const sqlOwnerAssignments = `SELECT a.id, a.user_id, a.hotel_id
  FROM assignments a
  JOIN roles r ON r.tenant_id=a.tenant_id AND r.id=a.role_id
  WHERE a.tenant_id=$1 AND r.system_role
    AND (r.code='HOTEL_OWNER' OR r.template_code='HOTEL_OWNER')`

const sqlHasOwnerAssignment = `SELECT EXISTS (` + sqlOwnerAssignments + ` AND a.user_id=$2::uuid)`

const sqlWouldRemoveLastActiveOwner = `WITH owner_assignments AS (` + sqlOwnerAssignments + `),
owner_workspaces AS (
  SELECT a.id, a.user_id, h.id AS hotel_id
  FROM owner_assignments a
  JOIN memberships m ON m.tenant_id=$1 AND m.user_id=a.user_id
  JOIN users u ON u.id=m.user_id
  JOIN hotels h ON h.tenant_id=$1 AND h.active AND (a.hotel_id IS NULL OR a.hotel_id=h.id)
  WHERE m.active AND u.active
)
SELECT EXISTS (SELECT 1 FROM owner_workspaces) AND NOT EXISTS (
  SELECT 1 FROM owner_workspaces
  WHERE user_id IS DISTINCT FROM nullif($2,'')::uuid
    AND id IS DISTINCT FROM nullif($3,'')::uuid
    AND hotel_id IS DISTINCT FROM nullif($4,'')::uuid
)`

func HasOwnerAssignment(c context.Context, tx pgx.Tx, tenant, member string) (bool, error) {
	var found bool
	err := tx.QueryRow(c, sqlHasOwnerAssignment, tenant, member).Scan(&found)
	return found, err
}

type OwnerRemoval struct {
	MemberID     string
	AssignmentID string
	HotelID      string
}

// KeepActiveOwner checks owner workspaces before a change. The caller holds the tenant lock.
func KeepActiveOwner(c context.Context, tx pgx.Tx, tenant string, removal OwnerRemoval) error {
	var removesLast bool
	if err := tx.QueryRow(c, sqlWouldRemoveLastActiveOwner, tenant, removal.MemberID, removal.AssignmentID, removal.HotelID).Scan(&removesLast); err != nil {
		return err
	}
	if removesLast {
		return httpx.Conflict("This business must keep at least one Owner with access to an active hotel.")
	}
	return nil
}
