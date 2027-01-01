package roles

import (
	"context"
	"errors"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func PostRole(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	perms := normalizePermissions(b.A("permissions"))
	if b.S("title") == "" || len(perms) == 0 {
		return nil, httpx.Bad("Title and permissions required.")
	}
	id := b.S("id")
	creating := id == ""
	if creating && !access.Has(s, "roles.create") {
		return nil, httpx.Denied()
	}
	if !creating && !access.Has(s, "roles.update") {
		return nil, httpx.Denied()
	}

	for _, code := range perms {
		if strings.HasPrefix(code, "platform.") {
			return nil, httpx.Bad("Platform permissions cannot be assigned to tenant roles.")
		}
		var ok bool
		if e := x.QueryRow(c, sqlPostRolePermissionAllowed, code).Scan(&ok); e != nil {
			return nil, e
		}
		if !ok {
			return nil, httpx.Bad("Unknown permission: " + code)
		}
	}

	var prior map[string]any
	if creating {
		if err := requirePermissionsAtDestination(s, perms, s.Hotel, false); err != nil {
			return nil, err
		}
	} else {
		role, err := lockRole(c, x, t, id)
		if err != nil {
			return nil, err
		}
		if role.system {
			return nil, httpx.Bad("Protected roles cannot be edited.")
		}
		before, err := rolePermissionCodes(c, x, t, id)
		if err != nil {
			return nil, err
		}
		var title, revision string
		if err = x.QueryRow(c, "SELECT r.title,"+access.AssignmentRevisionSQL+" FROM roles r WHERE r.tenant_id=$1 AND r.id=$2", t, id).Scan(&title, &revision); err != nil {
			return nil, err
		}
		if _, supplied := b["expected_permissions"]; supplied && (title != b.S("expected_title") || !sameSet(before, b.A("expected_permissions"))) {
			return nil, httpx.Conflict("Someone updated this role. Reload and review the latest changes.")
		}
		if _, supplied := b["expected_assignment_revision"]; supplied && revision != b.S("expected_assignment_revision") {
			return nil, httpx.Conflict("Staff assignments changed. Reload the role and review who will be affected.")
		}
		prior = map[string]any{"title": title, "permissions": before}
		if err = authorizeRoleEdit(c, x, s, id, perms); err != nil {
			return nil, err
		}
	}

	var e error
	if creating {
		e = x.QueryRow(c, sqlPostRoleInsert, t, b.S("title"), "").Scan(&id)
	} else {
		e = x.QueryRow(c, sqlPostRoleUpdate, t, id, b.S("title")).Scan(&id)
		if errors.Is(e, pgx.ErrNoRows) {
			return nil, httpx.Bad("Protected or missing role cannot be edited.")
		}
		if e == nil {
			_, e = x.Exec(c, sqlPostRoleDelete, t, id)
		}
	}
	if e != nil {
		return nil, e
	}
	for _, code := range perms {
		if _, e = x.Exec(c, sqlPostRoleInsert2, t, id, code); e != nil {
			return nil, e
		}
	}
	result := map[string]any{"id": id, "after": map[string]any{"title": b.S("title"), "permissions": perms}}
	if prior != nil {
		result["before"] = prior
	}
	return result, nil
}

func PostAssignment(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	roleID := b.S("role_id")
	userID := b.S("user_id")
	if roleID == "" || userID == "" {
		return nil, httpx.Bad("Member and role are required.")
	}
	// Lock before reading permissions so a concurrent role edit cannot change
	// the set after destination checks and before the assignment insert.
	meta, e := lockRole(c, x, t, roleID)
	if e != nil {
		return nil, e
	}
	if err := checkManagerAccess(c, x, s, meta.code); err != nil {
		return nil, err
	}
	ownerRole := meta.isOwner()
	if meta.system && !ownerRole {
		return nil, httpx.Bad("Protected system roles cannot be assigned through this action.")
	}
	if ownerRole {
		if !access.CanManageDelegation(s) {
			return nil, httpx.Denied()
		}
		if err := database.LockTenant(c, x, t); err != nil {
			return nil, err
		}
	}

	hotelID := strings.TrimSpace(b.S("hotel_id"))
	tenantWide := hotelID == "" || strings.EqualFold(hotelID, "ALL")
	if tenantWide {
		if !access.PermissionTenantWide(s, "roles.assign") && s.Mode != access.ModePlatformManagement {
			return nil, httpx.Bad("Tenant-wide role assignment requires business-wide authority.")
		}
		hotelID = ""
	} else {
		if !access.PermissionCoversHotel(s, "roles.assign", hotelID) && s.Mode != access.ModePlatformManagement {
			return nil, httpx.Denied()
		}
		var ok bool
		if e = x.QueryRow(c, sqlAssignmentHotelOK, t, hotelID).Scan(&ok); e != nil {
			return nil, e
		}
		if !ok {
			return nil, httpx.Bad("Hotel was not found or is inactive.")
		}
	}

	perms, e := rolePermissionCodes(c, x, t, roleID)
	if e != nil {
		return nil, e
	}
	if len(perms) == 0 && !access.CanManageDelegation(s) {
		return nil, httpx.Denied()
	}
	if err := requirePermissionsAtDestination(s, perms, hotelID, tenantWide); err != nil {
		return nil, err
	}
	for _, code := range perms {
		if err := access.RequireDelegation(c, x, s, userID, code, hotelID, "roles.assign", "grant"); err != nil {
			return nil, err
		}
	}

	var eligible bool
	err := x.QueryRow(c, `SELECT m.active AND u.active FROM memberships m JOIN users u ON u.id=m.user_id
    WHERE m.tenant_id=$1 AND m.user_id=$2 FOR SHARE OF m,u`, t, userID).Scan(&eligible)
	if errors.Is(err, pgx.ErrNoRows) || err == nil && !eligible {
		return nil, httpx.Bad("Select an active member of this company.")
	}
	if err != nil {
		return nil, err
	}
	q := sqlPostAssignmentInsert
	if ownerRole {
		q = sqlPostAssignmentInsertOwner
	}
	var assignmentID string
	e = x.QueryRow(c, q, t, userID, roleID, hotelID).Scan(&assignmentID, &userID, &roleID, &hotelID)
	if errors.Is(e, pgx.ErrNoRows) {
		return nil, httpx.Bad("Role assignment could not be created.")
	}
	if e != nil {
		return nil, e
	}
	return assignmentResult(assignmentID, userID, roleID, hotelID, true), nil
}

func checkManagerAccess(c context.Context, x pgx.Tx, s access.Scope, code string) error {
	if code == "HOTEL_MANAGER" && !access.CanManageDelegation(s) {
		level, err := access.StaffAuthority(c, x, s)
		if err != nil {
			return err
		}
		if level != "owner" {
			return httpx.Denied()
		}
	}
	return nil
}

func PostRevoke(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	id := b.S("id")
	var userID, roleID, hotelID string
	e := x.QueryRow(c, sqlAssignmentTarget, t, id).Scan(&userID, &roleID, &hotelID)
	if errors.Is(e, pgx.ErrNoRows) {
		return nil, httpx.Bad("Assignment was not found.")
	}
	if e != nil {
		return nil, e
	}
	if hotelID == "" {
		if !access.PermissionTenantWide(s, "roles.revoke") && s.Mode != access.ModePlatformManagement {
			return nil, httpx.Denied()
		}
	} else if !access.PermissionCoversHotel(s, "roles.revoke", hotelID) {
		return nil, httpx.Denied()
	}
	role, e := lockRole(c, x, t, roleID)
	if e != nil {
		return nil, e
	}
	if err := checkManagerAccess(c, x, s, role.code); err != nil {
		return nil, err
	}
	q := sqlPostRevokeDelete
	if role.system {
		if !role.isOwner() || !access.CanManageDelegation(s) {
			return nil, httpx.Denied()
		}
		if err := database.LockTenant(c, x, t); err != nil {
			return nil, err
		}
		if err := access.KeepActiveOwner(c, x, t, access.OwnerRemoval{AssignmentID: id}); err != nil {
			return nil, err
		}
		q = sqlPostRevokeDeleteOwner
	} else {
		perms, err := rolePermissionCodes(c, x, t, roleID)
		if err != nil {
			return nil, err
		}
		for _, code := range perms {
			if err := access.RequireDelegation(c, x, s, userID, code, hotelID, "roles.revoke", "revoke"); err != nil {
				return nil, err
			}
		}
	}
	// Coordinate legacy and bulk revocations with the Team editor's snapshot.
	if _, err := x.Exec(c, "SELECT 1 FROM memberships WHERE tenant_id=$1 AND user_id=$2 FOR UPDATE", t, userID); err != nil {
		return nil, err
	}
	if _, err := database.Exec(c, x, q, t, id); err != nil {
		return nil, err
	}
	return assignmentResult(id, userID, roleID, hotelID, false), nil
}

func assignmentResult(id, userID, roleID, hotelID string, active bool) map[string]any {
	return map[string]any{
		"ok": true, "id": id, "hotel_id": hotelID,
		"before": map[string]any{"active": !active},
		"after": map[string]any{
			"id": id, "user_id": userID, "role_id": roleID, "hotel_id": hotelID, "active": active,
		},
	}
}

func normalizePermissions(raw []string) []string {
	out := make([]string, 0, len(raw))
	seen := map[string]bool{}
	for _, p := range raw {
		code := strings.TrimSpace(p)
		if code == "" || seen[code] {
			continue
		}
		seen[code] = true
		out = append(out, code)
	}
	return out
}

type roleMeta struct {
	id       string
	system   bool
	code     string
	template string
}

func (m roleMeta) isOwner() bool {
	return m.system && (m.code == "HOTEL_OWNER" || m.template == "HOTEL_OWNER")
}

func lockRole(c context.Context, x pgx.Tx, tenant, roleID string) (roleMeta, error) {
	var m roleMeta
	e := x.QueryRow(c, sqlLockRole, tenant, roleID).Scan(&m.id, &m.system, &m.code, &m.template)
	if errors.Is(e, pgx.ErrNoRows) {
		return m, httpx.Bad("Role was not found.")
	}
	if e != nil {
		return m, e
	}
	return m, nil
}

func rolePermissionCodes(c context.Context, x pgx.Tx, tenant, roleID string) ([]string, error) {
	rs, e := x.Query(c, sqlRolePermissionCodes, tenant, roleID)
	if e != nil {
		return nil, e
	}
	defer rs.Close()
	var perms []string
	for rs.Next() {
		var perm string
		if e = rs.Scan(&perm); e != nil {
			return nil, e
		}
		perms = append(perms, perm)
	}
	return perms, rs.Err()
}

type roleAssignment struct {
	user, hotel string
}

func roleAssignments(c context.Context, x pgx.Tx, tenant, roleID string) ([]roleAssignment, error) {
	rs, e := x.Query(c, sqlRoleAssignments, tenant, roleID)
	if e != nil {
		return nil, e
	}
	defer rs.Close()
	var assignments []roleAssignment
	for rs.Next() {
		var assignment roleAssignment
		if e = rs.Scan(&assignment.user, &assignment.hotel); e != nil {
			return nil, e
		}
		assignments = append(assignments, assignment)
	}
	return assignments, rs.Err()
}

// The role row is locked before checking existing recipients and permission changes.
func authorizeRoleEdit(c context.Context, x pgx.Tx, s access.Scope, roleID string, permissions []string) error {
	if access.CanManageDelegation(s) {
		return nil
	}
	assignments, err := roleAssignments(c, x, s.Tenant, roleID)
	if err != nil {
		return err
	}
	if len(assignments) == 0 {
		return requirePermissionsAtDestination(s, permissions, s.Hotel, false)
	}
	previous, err := rolePermissionCodes(c, x, s.Tenant, roleID)
	if err != nil {
		return err
	}
	type permissionChange struct{ code, action string }
	var changes []permissionChange
	for _, code := range permissions {
		if !slices.Contains(previous, code) {
			changes = append(changes, permissionChange{code, "grant"})
		}
	}
	for _, code := range previous {
		if !slices.Contains(permissions, code) {
			changes = append(changes, permissionChange{code, "revoke"})
		}
	}
	for _, assignment := range assignments {
		if err := requireRoleEditAuthority(s, assignment.hotel); err != nil {
			return err
		}
		if err := requirePermissionsAtDestination(s, permissions, assignment.hotel, assignment.hotel == ""); err != nil {
			return err
		}
		for _, change := range changes {
			if err := access.RequireDelegation(c, x, s, assignment.user, change.code, assignment.hotel, "roles.update", change.action); err != nil {
				return err
			}
		}
	}
	return nil
}

func requireRoleEditAuthority(s access.Scope, hotelID string) error {
	if hotelID == "" {
		if !access.PermissionTenantWide(s, "roles.update") {
			return httpx.Bad("This role has business-wide assignments; updating it requires business-wide authority.")
		}
	} else if !access.PermissionCoversHotel(s, "roles.update", hotelID) {
		return httpx.Bad("This role is assigned outside your hotel scope and cannot be edited here.")
	}
	return nil
}

// requirePermissionsAtDestination checks each permission against the target hotel
// (or business-wide when tenantWide). Current-hotel Has() alone is not enough.
// admin.manage is not a substitute for holding the destination permission.
func requirePermissionsAtDestination(s access.Scope, perms []string, hotelID string, tenantWide bool) error {
	if s.Mode == access.ModePlatformManagement {
		return nil
	}
	for _, perm := range perms {
		if tenantWide || hotelID == "" {
			if access.PermissionTenantWide(s, perm) {
				continue
			}
			return httpx.Bad("Cannot grant or assign permission without business-wide authority: " + perm)
		}
		if access.PermissionCoversHotel(s, perm, hotelID) {
			continue
		}
		return httpx.Bad("Cannot grant or assign a permission you do not hold at the destination hotel: " + perm)
	}
	return nil
}
