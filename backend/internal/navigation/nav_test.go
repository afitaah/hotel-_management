package navigation

import "testing"

func TestFilterMenusHidesWithoutPermission(t *testing.T) {
	ms := []map[string]any{
		{"code": "DASHBOARD", "parent_code": "", "permission_code": "dashboard.view", "visible": true, "route": "/dashboard"},
		{"code": "ROOMS", "parent_code": "", "permission_code": "rooms.view", "visible": true, "route": "/rooms"},
	}
	markModulesAvailable(ms)
	perm := map[string]bool{"dashboard.view": true}
	out := FilterMenus(ms, perm, false)
	if len(out) != 1 || out[0]["code"] != "DASHBOARD" {
		t.Fatalf("expected dashboard only, got %#v", out)
	}
}

func TestFilterMenusManagementShowsHidden(t *testing.T) {
	ms := []map[string]any{
		{"code": "ADMIN", "parent_code": "", "permission_code": "hotels.view", "visible": false, "route": "/settings"},
	}
	markModulesAvailable(ms)
	perm := map[string]bool{"hotels.view": true}
	if len(FilterMenus(ms, perm, false)) != 0 {
		t.Fatal("tenant mode should hide invisible menus")
	}
	out := FilterMenus(ms, perm, true)
	if len(out) != 1 {
		t.Fatalf("management mode should surface authorized hidden menus, got %#v", out)
	}
}

func TestManagementIndexIgnoresMissingParents(t *testing.T) {
	ms := []map[string]any{
		{"code": "RATES", "parent_code": "MISSING", "permission_code": "rates.view", "visible": true, "route": "/rates", "title": "Tariffs", "icon": "wallet"},
	}
	markModulesAvailable(ms)
	perm := map[string]bool{"rates.view": true}
	if len(FilterMenus(ms, perm, true)) != 0 {
		t.Fatal("sidebar filter still drops orphaned parents")
	}
	idx := ManagementIndex(ms, perm)
	if len(idx) != 1 || idx[0]["route"] != "/rates" {
		t.Fatalf("management index must list authorized routes even without a parent, got %#v", idx)
	}
}

func TestSettingsUsesItsReadPermissions(t *testing.T) {
	menus := []map[string]any{{"code": "ADMIN", "route": "/settings", "permission_code": "hotels.view", "visible": true}}
	markModulesAvailable(menus)
	perm := map[string]bool{"roles.view": true}
	if len(FilterMenus(menus, perm, false)) != 1 || len(ManagementIndex(menus, perm)) != 1 {
		t.Fatal("Settings must be reachable with any Settings read permission")
	}
}

func TestStaffMenuRequiresDerivedAuthority(t *testing.T) {
	menus := []map[string]any{{"code": "STAFF_ROLES", "route": "/staff", "visible": true}}
	markModulesAvailable(menus)
	perm := map[string]bool{"roles.view": true, "members.view": true}
	if len(FilterMenus(menus, perm, false)) != 0 || len(ManagementIndex(menus, perm)) != 0 {
		t.Fatal("Staff directory exposed without authority")
	}
	perm["staff.manage"] = true
	if len(FilterMenus(menus, perm, false)) != 1 {
		t.Fatal("Missing staff directory")
	}
	menus[0]["visible"] = false
	if len(FilterMenus(menus, perm, false)) != 0 {
		t.Fatal("Hidden staff directory remained visible")
	}
}

func markModulesAvailable(menus []map[string]any) {
	for _, menu := range menus {
		menu["module_ready"] = true
		menu["module_entitled"] = true
		menu["module_enabled"] = true
	}
}
