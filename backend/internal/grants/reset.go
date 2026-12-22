package grants

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

type grantVersion struct {
	ID             string `json:"id"`
	PermissionCode string `json:"permission_code"`
	Version        int    `json:"version"`
}

func PostUserGrantReset(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	userID, reason := b.S("user_id"), b.S("reason")
	if userID == "" || b.S("hotel_id") == "" {
		return nil, httpx.Bad("Choose a member and a grant scope to reset.")
	}
	if len(reason) < 3 {
		return nil, httpx.Bad("Provide a short reason for resetting these grants.")
	}
	hotel := grantHotel(b)
	canRevoke := access.PermissionCoversHotel(s, "roles.revoke", hotel)
	if hotel == "" {
		canRevoke = access.PermissionTenantWide(s, "roles.revoke")
	}
	if !canRevoke || (s.Mode == access.ModeMember && strings.EqualFold(userID, s.User.ID)) {
		return nil, httpx.Denied()
	}
	var expected map[string]int
	if err := json.Unmarshal(b["expected_versions"], &expected); err != nil || len(expected) == 0 {
		return nil, httpx.Bad("Review the grant versions before resetting access.")
	}
	for _, version := range expected {
		if version < 1 {
			return nil, httpx.Bad("Review the grant versions before resetting access.")
		}
	}

	// Grant, revoke, and reset share this lock so the reviewed set stays current through commit.
	if err := database.LockTenant(c, x, s.Tenant); err != nil {
		return nil, err
	}
	raw, err := database.List(c, x, sqlGrantsAtScope, s.Tenant, userID, hotel)
	if err != nil {
		return nil, err
	}
	var current []grantVersion
	if err := json.Unmarshal(raw, &current); err != nil {
		return nil, err
	}
	stale := httpx.Conflict("Supplemental grants changed. Refresh the page and review the reset.")
	if len(current) != len(expected) {
		return nil, stale
	}
	for _, grant := range current {
		if expected[grant.ID] != grant.Version {
			return nil, stale
		}
		if err := access.RequireDelegation(c, x, s, userID, grant.PermissionCode, hotel, "roles.revoke", "revoke"); err != nil {
			return nil, err
		}
	}
	revoked := make([]grantVersion, 0, len(current))
	for _, grant := range current {
		version, err := revokeGrant(c, x, s, grant.ID, grant.Version, reason)
		if err != nil {
			return nil, err
		}
		grant.Version = version
		revoked = append(revoked, grant)
	}
	return map[string]any{
		"ok": true, "id": userID, "hotel_id": hotel, "revoked_count": len(revoked),
		"before": map[string]any{"user_id": userID, "hotel_id": hotel, "active_grants": current},
		"after": map[string]any{
			"user_id": userID, "hotel_id": hotel, "active_grants": []grantVersion{},
			"revoked_grants": revoked, "reason": reason,
		},
	}, nil
}
