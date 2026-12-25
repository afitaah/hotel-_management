package access

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
)

const (
	ModeMember             = "member"
	ModePlatformManagement = "platform_management"

	CapTenantsManage          = "tenants.manage"
	CapTenantWorkspaceEnter   = "tenant_workspace.enter"
	CapTenantConfigManage     = "tenant_config.manage"
	CapTenantOperationsManage = "tenant_operations.manage"
	CapAccessDelegate         = "access.delegate"
	CapAuditView              = "audit.view"
	CapHotelSalesView         = "hotel_sales.view"
	CapSubscriptionsManage    = "subscriptions.manage"
)

// Configuration allowlist: hotel/org setup without day-to-day guest ops.
var managementConfigAllowlist = map[string]bool{
	"GET:context": true, "GET:dashboard": true, "GET:reports": true, "GET:settings": true, "GET:user-access": true,
	"GET:rooms": true, "GET:room-types": true, "GET:rates": true, "GET:available-rooms": true,
	"GET:rate-history": true, "GET:rate-imports": true, "GET:rates-template": true, "GET:rates-import-errors": true,
	"POST:hotel": true, "POST:rooms": true, "POST:room-types": true, "POST:rates": true, "POST:room-ready": true,
	"POST:rates-import-preview": true, "POST:rates-import-commit": true, "POST:rates-retire": true,
	"GET:laundry-services": true, "POST:laundry-services": true,
	"POST:laundry-service-update": true, "POST:laundry-service-status": true,
	"POST:menu": true, "POST:module": true, "POST:branch-module": true, "POST:member": true,
}

var managementDelegationAllowlist = map[string]bool{
	"POST:team-roles":  true,
	"POST:role-access": true,
	"GET:context":      true, "GET:settings": true, "GET:user-access": true,
	"POST:role": true, "POST:assignment": true, "POST:revoke": true,
	"POST:member": true, "POST:user-grant": true, "POST:user-grant-revoke": true,
	"POST:user-grant-reset": true, "POST:user-delegation": true,
}

// Operational allowlist: guest/stay/folio day-to-day work (no refund/reverse/night close by default).
var managementOpsAllowlist = map[string]bool{
	"GET:context": true, "GET:dashboard": true, "GET:reports": true,
	"GET:rooms": true, "GET:room-types": true, "GET:rates": true, "GET:available-rooms": true,
	"GET:guests": true, "GET:reservations": true, "GET:stay-history": true, "GET:room-calendar": true, "GET:folios": true, "GET:folio-entries": true,
	"GET:housekeeping": true, "GET:staff": true, "GET:night-audit": true,
	"POST:guests": true, "POST:reservations": true, "POST:cancel": true, "POST:no-show": true,
	"POST:check-in": true, "POST:check-out": true, "POST:charge": true, "POST:payment": true,
	"POST:housekeeping": true, "POST:room-ready": true,
}

var managementConfigPermCodes = []string{
	"rooms.view", "rooms.create", "rooms.update", "rooms.deactivate", "rooms.ready",
	"room_types.view", "room_types.create", "room_types.update", "room_types.deactivate",
	"rates.view", "rates.create", "rates.update", "rates.import",
	"laundry.view", "laundry.create", "laundry.update", "laundry.deactivate",
	"hotels.view", "hotels.update", "hotels.deactivate",
	"members.view", "members.create", "members.update",
	"roles.view",
	"menus.view", "menus.manage",
	"modules.view", "modules.manage",
	"dashboard.view",
}

var managementOpsPermCodes = []string{
	"dashboard.view",
	"rooms.view", "rooms.ready",
	"room_types.view", "rates.view",
	"guests.view", "guests.create",
	"reservations.view", "reservations.create", "reservations.cancel", "reservations.rate_override",
	"stays.check_in", "stays.check_out",
	"folios.view", "folios.charge",
	"payments.collect",
	"housekeeping.view", "housekeeping.manage",
	"night_audit.view",
}

func managementPermsForCaps(caps map[string]bool) map[string]bool {
	out := map[string]bool{}
	if caps[CapTenantConfigManage] {
		for _, c := range managementConfigPermCodes {
			out[c] = true
		}
	}
	if caps[CapTenantOperationsManage] {
		for _, c := range managementOpsPermCodes {
			out[c] = true
		}
	}
	if caps[CapAccessDelegate] {
		for _, c := range []string{
			"roles.view", "roles.create", "roles.update", "roles.assign", "roles.revoke",
			"members.view", "members.create", "members.update", "members.deactivate",
		} {
			out[c] = true
		}
	}
	if caps[CapAuditView] {
		out["audit.view"] = true
	}
	return out
}

// managementPerms is the full default Manage Business set (config + operations).
func managementPerms() map[string]bool {
	return managementPermsForCaps(map[string]bool{
		CapTenantConfigManage:     true,
		CapTenantOperationsManage: true,
		CapAccessDelegate:         true,
		CapAuditView:              true,
	})
}

func ManagementOperationAllowed(method, op string, caps map[string]bool) bool {
	key := method + ":" + op
	if caps[CapTenantConfigManage] && managementConfigAllowlist[key] {
		return true
	}
	if caps[CapTenantOperationsManage] && managementOpsAllowlist[key] {
		return true
	}
	if caps[CapAccessDelegate] && managementDelegationAllowlist[key] {
		return true
	}
	if caps[CapAuditView] && (key == "GET:audit" || key == "GET:context") {
		return true
	}
	return false
}

// InactiveHotelRecoveryWrite allows reactivation of the selected workspace hotel only.
// Reads stay available for the recovery screen; other writes (create hotel, sibling hotel, guests) stay blocked.
func InactiveHotelRecoveryWrite(op, selectedHotel, targetHotelID string, activeRequested, hasActiveField bool) bool {
	return op == "hotel" && hasActiveField && activeRequested && targetHotelID != "" && targetHotelID == selectedHotel
}

func LoadPlatformCapabilities(ctx context.Context, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, userID string) (map[string]bool, error) {
	rows, err := q.Query(ctx, `SELECT capability FROM platform_capabilities WHERE user_id=$1::uuid`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	caps := map[string]bool{}
	for rows.Next() {
		var c string
		if err := rows.Scan(&c); err != nil {
			return nil, err
		}
		caps[c] = true
	}
	return caps, rows.Err()
}

// ResolveRequest chooses membership scope or verified platform management context.
func ResolveRequest(ctx context.Context, tx pgx.Tx, u Identity, tenant, hotel, managementToken, loginSessionHash string) (Scope, error) {
	token := strings.TrimSpace(managementToken)
	if token != "" {
		return ResolveManagement(ctx, tx, u, token, tenant, hotel, loginSessionHash)
	}
	s, e := Resolve(ctx, tx, u, tenant, hotel)
	if e != nil {
		return s, e
	}
	s.Mode = ModeMember
	return s, nil
}

func ResolveManagement(ctx context.Context, tx pgx.Tx, u Identity, managementToken, tenant, hotel, loginSessionHash string) (Scope, error) {
	s := Scope{User: u, Tenant: tenant, Hotel: hotel, Perm: map[string]bool{}, Mode: ModePlatformManagement}
	if !u.Platform {
		return s, httpx.Denied()
	}
	if tenant == "" || hotel == "" {
		return s, httpx.Bad("Select tenant and hotel.")
	}
	if loginSessionHash == "" {
		return s, httpx.Problem{Code: 401, Message: "Sign in required."}
	}
	var sessionID, sessionTenant, sessionHotel string
	e := tx.QueryRow(ctx, sqlManagementSelect, tokenHash(managementToken), u.ID, loginSessionHash).
		Scan(&sessionID, &sessionTenant, &sessionHotel)
	if errors.Is(e, pgx.ErrNoRows) {
		return s, httpx.Problem{Code: 403, Message: "Management session is invalid, expired or revoked."}
	}
	if e != nil {
		return s, e
	}
	if sessionTenant != tenant || sessionHotel != hotel {
		return s, httpx.Denied()
	}
	if e = database.SetTenant(ctx, tx, tenant); e != nil {
		return s, e
	}
	var ok bool
	e = tx.QueryRow(ctx, sqlManagementTargetOK, tenant, hotel).Scan(&ok)
	if e != nil {
		return s, e
	}
	if !ok {
		return s, httpx.Problem{Code: 403, Message: "Business or hotel is not available for management."}
	}
	if e = tx.QueryRow(ctx, sqlManagementHotelActive, tenant, hotel).Scan(&s.HotelActive); e != nil {
		return s, e
	}
	caps, err := LoadPlatformCapabilities(ctx, tx, u.ID)
	if err != nil {
		return s, err
	}
	if !caps[CapTenantWorkspaceEnter] {
		return s, httpx.Problem{Code: 403, Message: "Platform capability tenant_workspace.enter is required."}
	}
	perms := managementPermsForCaps(caps)
	if len(perms) == 0 {
		return s, httpx.Problem{Code: 403, Message: "No Manage Business capabilities are granted for this administrator."}
	}
	perms, err = filterPermsByTenantModules(ctx, tx, tenant, s.Hotel, perms)
	if err != nil {
		return s, err
	}
	if len(perms) == 0 {
		return s, httpx.Problem{Code: 403, Message: "No entitled and active modules are available for Manage Business in this workspace."}
	}
	s.ManagementSessionID = sessionID
	s.ManagementCaps = caps
	s.Perm = perms
	s.ScopeByPerm = map[string]*PermScope{}
	for code := range s.Perm {
		s.ScopeByPerm[code] = &PermScope{TenantWide: true, Hotels: map[string]bool{}}
	}
	return s, nil
}

// filterPermsByTenantModules keeps only permissions whose modules are ready, entitled, and enabled.
func filterPermsByTenantModules(ctx context.Context, tx pgx.Tx, tenant, hotel string, perms map[string]bool) (map[string]bool, error) {
	rows, err := tx.Query(ctx, sqlTenantActivePermissionCodes, tenant, hotel)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	active := map[string]bool{}
	for rows.Next() {
		var code string
		if err := rows.Scan(&code); err != nil {
			return nil, err
		}
		active[code] = true
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	out := map[string]bool{}
	for code := range perms {
		if active[code] {
			out[code] = true
		}
	}
	return out, nil
}
