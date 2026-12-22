package roles

import (
	"testing"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/httpx"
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

func TestRequireRoleEditAuthority(t *testing.T) {
	s := access.Scope{
		Hotel: "h1",
		ScopeByPerm: map[string]*access.PermScope{
			"roles.update": {Hotels: map[string]bool{"h1": true}},
		},
	}
	if err := requireRoleEditAuthority(s, "h1"); err != nil {
		t.Fatalf("edit at own hotel should pass: %v", err)
	}
	if err := requireRoleEditAuthority(s, "h2"); err == nil {
		t.Fatal("edit affecting other hotel must fail")
	}
	err := requireRoleEditAuthority(s, "")
	if err == nil {
		t.Fatal("edit affecting tenant-wide assignment must fail")
	}
	if p, ok := err.(httpx.Problem); !ok || p.Code != 400 {
		t.Fatalf("want 400 problem, got %v", err)
	}
}
