package roles

import (
	"testing"

	"hms.local/backend/internal/access"
)

func TestRequirePermissionsAtDestination(t *testing.T) {
	s := access.Scope{
		Hotel: "h1",
		ScopeByPerm: map[string]*access.PermScope{
			"rooms.create": {Hotels: map[string]bool{"h1": true}},
			"rooms.view":   {TenantWide: true, Hotels: map[string]bool{}},
		},
	}
	if err := requirePermissionsAtDestination(s, []string{"rooms.create"}, "h1", false); err != nil {
		t.Fatalf("expected create at h1 allowed: %v", err)
	}
	if err := requirePermissionsAtDestination(s, []string{"rooms.create"}, "h2", false); err == nil {
		t.Fatal("expected create at h2 denied")
	}
	if err := requirePermissionsAtDestination(s, []string{"rooms.create"}, "", true); err == nil {
		t.Fatal("expected tenant-wide create denied")
	}
	if err := requirePermissionsAtDestination(s, []string{"rooms.view"}, "", true); err != nil {
		t.Fatalf("tenant-wide view should be allowed: %v", err)
	}
}

func TestPlatformRoleEditAuthority(t *testing.T) {
	s := access.Scope{Mode: access.ModeMember, Perm: map[string]bool{"roles.update": true, "admin.manage": true}, ManagementCaps: map[string]bool{access.CapAccessDelegate: true}}
	if access.CanEditRoles(s) {
		t.Fatal("member session allowed to edit roles")
	}
	s.Mode = access.ModePlatformManagement
	if !access.CanEditRoles(s) {
		t.Fatal("authorized platform session denied")
	}
	delete(s.ManagementCaps, access.CapAccessDelegate)
	if access.CanEditRoles(s) {
		t.Fatal("missing delegation authority")
	}
}
