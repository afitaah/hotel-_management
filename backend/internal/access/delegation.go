package access

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/httpx"
)

const sqlLockDelegation = `SELECT id::text FROM user_delegations
WHERE tenant_id=$1 AND delegate_user_id=$2::uuid AND recipient_user_id=$3::uuid
  AND permission_code=$4 AND hotel_id IS NOT DISTINCT FROM nullif($5,'')::uuid AND action=$6
FOR KEY SHARE`

func CanManageDelegation(s Scope) bool {
	return s.Mode == ModePlatformManagement && s.ManagementCaps[CapAccessDelegate] && Has(s, "roles.assign")
}

func CanDelegateAt(s Scope, recipient, code, hotel, capability string) bool {
	if s.Mode != ModeMember || strings.EqualFold(recipient, s.User.ID) {
		return false
	}
	if hotel == "" {
		return PermissionTenantWide(s, capability) && PermissionTenantWide(s, code)
	}
	return PermissionCoversHotel(s, capability, hotel) && PermissionCoversHotel(s, code, hotel)
}

// RequireDelegation holds the exact rule until commit so removal and use are ordered.
// Platform access administrators bypass the rule. Hotel Owners may grant or revoke
// within their own authority without a platform-issued row. Other member delegates
// still need an explicit user_delegations rule for the recipient and permission.
func RequireDelegation(c context.Context, x pgx.Tx, s Scope, recipient, code, hotel, capability, action string) error {
	if CanManageDelegation(s) {
		return nil
	}
	if !CanDelegateAt(s, recipient, code, hotel, capability) {
		return httpx.Denied()
	}
	owner, err := HasOwnerAssignment(c, x, s.Tenant, s.User.ID)
	if err != nil {
		return err
	}
	if owner {
		return nil
	}
	var id string
	err = x.QueryRow(c, sqlLockDelegation, s.Tenant, s.User.ID, recipient, code, hotel, action).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.Denied()
	}
	return err
}
