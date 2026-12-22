package access

import "testing"

func TestRequire(t *testing.T) {
	s := Scope{Perm: map[string]bool{"rooms.view": true}}
	if Require(s, "rooms.view") != nil {
		t.Fatal("expected access")
	}
	if Require(s, "rooms.manage") == nil {
		t.Fatal("write must be denied")
	}
	if Require(Scope{}, "rooms.view") == nil {
		t.Fatal("empty scope must be denied")
	}
}

func TestPermissionCoversHotel(t *testing.T) {
	s := Scope{
		Hotel: "h1",
		Perm:  map[string]bool{"hotels.update": true},
		ScopeByPerm: map[string]*PermScope{
			"hotels.update":  {Hotels: map[string]bool{"h1": true}},
			"dashboard.view": {TenantWide: true, Hotels: map[string]bool{}},
		},
	}
	s.Perm["dashboard.view"] = true
	if !PermissionCoversHotel(s, "hotels.update", "h1") {
		t.Fatal("hotel-scoped permission must cover its hotel")
	}
	if PermissionCoversHotel(s, "hotels.update", "h2") {
		t.Fatal("hotel-scoped permission must not cover another hotel")
	}
	if !PermissionTenantWide(s, "dashboard.view") {
		t.Fatal("tenant-wide permission should be detected")
	}
	if PermissionTenantWide(s, "hotels.update") {
		t.Fatal("hotel-scoped permission is not tenant-wide")
	}
}

func TestHotelAuthorized(t *testing.T) {
	scoped := Scope{Hotel: "h1", ScopeByPerm: map[string]*PermScope{
		"rooms.view": {Hotels: map[string]bool{"h1": true}},
	}}
	if !HotelAuthorized(scoped, "h1") {
		t.Fatal("current hotel must be allowed")
	}
	if HotelAuthorized(scoped, "h2") {
		t.Fatal("other hotel must be denied without tenant-wide sources")
	}
	wide := Scope{Hotel: "h1", ScopeByPerm: map[string]*PermScope{
		"dashboard.view": {TenantWide: true, Hotels: map[string]bool{}},
	}}
	if !HotelAuthorized(wide, "h2") {
		t.Fatal("any tenant-wide source may list other hotels")
	}
}

func TestManagementAllowlist(t *testing.T) {
	full := map[string]bool{
		CapTenantConfigManage:     true,
		CapTenantOperationsManage: true,
		CapAccessDelegate:         true,
		CapAuditView:              true,
	}
	if !ManagementOperationAllowed("GET", "context", full) {
		t.Fatal("context read should be allowlisted")
	}
	if !ManagementOperationAllowed("GET", "rooms", full) {
		t.Fatal("rooms read should be allowlisted")
	}
	if !ManagementOperationAllowed("POST", "rooms", full) {
		t.Fatal("phase 04 should allow room writes in management mode")
	}
	if !ManagementOperationAllowed("GET", "settings", full) {
		t.Fatal("phase 04 should allow settings in management mode")
	}
	if ManagementOperationAllowed("POST", "night-audit", full) {
		t.Fatal("default management mode must not close night audit")
	}
	if ManagementOperationAllowed("POST", "refund-credit", full) {
		t.Fatal("default management mode must not refund")
	}
	if ManagementOperationAllowed("POST", "unknown-op", full) {
		t.Fatal("unknown ops must stay blocked")
	}
	perms := managementPerms()
	if perms["payments.refund"] || perms["night_audit.close"] || perms["folios.reverse"] {
		t.Fatal("sensitive financial close permissions must stay out of default management set")
	}
	if !perms["hotels.update"] || !perms["rooms.create"] {
		t.Fatal("configuration permissions remain in management set")
	}

	configOnly := map[string]bool{CapTenantConfigManage: true}
	if !ManagementOperationAllowed("POST", "rooms", configOnly) {
		t.Fatal("config capability must allow room setup")
	}
	if ManagementOperationAllowed("POST", "guests", configOnly) {
		t.Fatal("config capability must not allow guest create")
	}
	opsOnly := map[string]bool{CapTenantOperationsManage: true}
	if !ManagementOperationAllowed("POST", "guests", opsOnly) {
		t.Fatal("ops capability must allow guest create")
	}
	if ManagementOperationAllowed("POST", "rooms", opsOnly) {
		t.Fatal("ops capability must not allow room setup writes")
	}
	for _, caps := range []map[string]bool{configOnly, opsOnly} {
		if ManagementOperationAllowed("GET", "audit", caps) || managementPermsForCaps(caps)["audit.view"] {
			t.Fatal("setup and operations capabilities must not grant audit access")
		}
	}
	auditOnly := map[string]bool{CapAuditView: true}
	if !ManagementOperationAllowed("GET", "audit", auditOnly) || !managementPermsForCaps(auditOnly)["audit.view"] {
		t.Fatal("the explicit audit capability must allow audit reads")
	}
}

func TestInactiveHotelRecoveryWrite(t *testing.T) {
	selected := "h-selected"
	if !InactiveHotelRecoveryWrite("hotel", selected, selected, true, true) {
		t.Fatal("reactivation of the selected hotel must be allowed")
	}
	if InactiveHotelRecoveryWrite("hotel", selected, "h-other", true, true) {
		t.Fatal("reactivating a sibling hotel must stay blocked")
	}
	if InactiveHotelRecoveryWrite("hotel", selected, "", true, true) {
		t.Fatal("hotel create without selected id is not recovery")
	}
	if InactiveHotelRecoveryWrite("hotel", selected, selected, false, true) {
		t.Fatal("deactivation write is not a recovery write")
	}
	if InactiveHotelRecoveryWrite("hotel", selected, selected, false, false) {
		t.Fatal("hotel rename without active flag is not recovery")
	}
	if InactiveHotelRecoveryWrite("reservations", selected, selected, true, true) {
		t.Fatal("bookings must stay blocked while inactive")
	}
	if InactiveHotelRecoveryWrite("guests", selected, "", false, false) {
		t.Fatal("guest writes must stay blocked while inactive")
	}
}

func TestAdminManageDoesNotOverrideGranularScope(t *testing.T) {
	s := Scope{
		Hotel: "h1",
		Perm:  map[string]bool{"admin.manage": true, "roles.assign": true},
		ScopeByPerm: map[string]*PermScope{
			"admin.manage":    {TenantWide: true, Hotels: map[string]bool{}},
			"roles.assign":    {Hotels: map[string]bool{"h1": true}},
			"payments.refund": {Hotels: map[string]bool{}},
		},
	}
	if PermissionTenantWide(s, "payments.refund") {
		t.Fatal("admin.manage must not make other permissions tenant-wide")
	}
	if PermissionCoversHotel(s, "payments.refund", "h1") {
		t.Fatal("admin.manage must not cover unrelated permissions at a hotel")
	}
	if !PermissionCoversHotel(s, "roles.assign", "h1") {
		t.Fatal("explicit hotel-scoped roles.assign should still cover h1")
	}
}

func TestManagementDelegationRequiresItsOwnCapability(t *testing.T) {
	withoutDelegation := map[string]bool{
		CapTenantConfigManage:     true,
		CapTenantOperationsManage: true,
	}
	delegate := map[string]bool{CapAccessDelegate: true}
	for _, op := range []string{"role", "assignment", "revoke", "user-grant", "user-grant-revoke", "user-grant-reset", "user-delegation"} {
		if ManagementOperationAllowed("POST", op, withoutDelegation) {
			t.Errorf("%s must require access.delegate", op)
		}
		if !ManagementOperationAllowed("POST", op, delegate) {
			t.Errorf("access.delegate must allow %s", op)
		}
	}
	ordinaryPerms := managementPermsForCaps(withoutDelegation)
	delegatePerms := managementPermsForCaps(delegate)
	for _, code := range []string{"roles.create", "roles.update", "roles.assign", "roles.revoke", "members.deactivate"} {
		if ordinaryPerms[code] || !delegatePerms[code] {
			t.Errorf("%s must be reserved for access.delegate", code)
		}
	}
}
