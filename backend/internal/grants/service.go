package grants

import (
	"context"
	"encoding/json"
	"errors"
	"sort"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/members"
	"hms.local/backend/internal/navigation"
	"hms.local/backend/internal/request"
)

func GetUserAccess(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	userID := b.S("user_id")
	if userID == "" {
		return nil, httpx.Bad("user_id is required.")
	}
	scopeHotel := b.S("hotel_id")
	if scopeHotel == "" {
		scopeHotel = s.Hotel
	}
	canRead, readWide := false, false
	for _, code := range []string{"members.view", "roles.view", "roles.assign", "roles.revoke", "admin.manage"} {
		canRead = canRead || access.PermissionCoversHotel(s, code, scopeHotel)
		readWide = readWide || access.PermissionTenantWide(s, code)
	}
	if op == "staff-preview" {
		if err := members.CanPreview(c, x, s, userID, scopeHotel); err != nil {
			return nil, err
		}
		canRead, readWide = true, false
	}
	if !canRead {
		return nil, httpx.Denied()
	}
	if scopeHotel != s.Hotel {
		var exists bool
		if err := x.QueryRow(c, sqlHotelOK, t, scopeHotel).Scan(&exists); err != nil {
			return nil, err
		}
		if !exists {
			return nil, httpx.Denied()
		}
	}
	var assignmentHotel any = scopeHotel
	if readWide {
		assignmentHotel = nil
	}
	var id, name, email string
	var active bool
	e := x.QueryRow(c, sqlMemberLookup, t, userID).Scan(&id, &name, &email, &active)
	if errors.Is(e, pgx.ErrNoRows) {
		return nil, httpx.Bad("Member was not found.")
	}
	if e != nil {
		return nil, e
	}
	workspaceBlock := ""
	if !active {
		workspaceBlock = "Member inactive"
	} else {
		canEnter, err := access.MemberCanEnterHotel(c, x, t, id, scopeHotel)
		if err != nil {
			return nil, err
		}
		if !canEnter {
			workspaceBlock = "Member cannot enter this hotel's workspace"
		}
	}
	assignments, e := database.List(c, x, sqlAssignmentsForUser, t, userID, assignmentHotel)
	if e != nil {
		return nil, e
	}
	grantsRaw, e := database.List(c, x, sqlGrantsForUser, t, userID, scopeHotel)
	if e != nil {
		return nil, e
	}
	inheritedRaw, e := database.List(c, x, sqlInheritedSources, t, userID, scopeHotel)
	if e != nil {
		return nil, e
	}
	effective := map[string][]map[string]string{}
	wide := map[string]bool{}
	var inheritedRows []map[string]any
	_ = json.Unmarshal(inheritedRaw, &inheritedRows)
	for _, row := range inheritedRows {
		code, _ := row["permission_code"].(string)
		role, _ := row["role"].(string)
		hotel, _ := row["hotel"].(string)
		effective[code] = append(effective[code], map[string]string{"kind": "inherited", "detail": role + " · " + hotel})
		wide[code] = wide[code] || row["tenant_wide"] == true
	}
	var grantRows []map[string]any
	_ = json.Unmarshal(grantsRaw, &grantRows)
	for _, row := range grantRows {
		code, _ := row["permission_code"].(string)
		hotel, _ := row["hotel"].(string)
		effective[code] = append(effective[code], map[string]string{"kind": "grant", "detail": "Additional · " + hotel})
		wide[code] = wide[code] || row["hotel_id"] == nil
	}
	modState, e := loadPermissionModuleState(c, x, t, scopeHotel)
	if e != nil {
		return nil, e
	}
	activePerm := map[string]bool{}
	if workspaceBlock == "" {
		target, err := access.Resolve(c, x, access.Identity{ID: id}, t, scopeHotel)
		if err != nil {
			return nil, err
		}
		activePerm = target.Perm
	}
	codes := make([]string, 0, len(activePerm))
	for code := range activePerm {
		codes = append(codes, code)
	}
	sort.Strings(codes)
	blocked := map[string]string{}
	for code, st := range modState {
		if activePerm[code] {
			continue
		}
		switch {
		case workspaceBlock != "":
			blocked[code] = workspaceBlock
		case code == "roles.update":
			blocked[code] = "Only authorized platform administrators can edit roles"
		case !st.ready:
			blocked[code] = "Module not ready"
		case !st.entitled:
			blocked[code] = "Module not entitled"
		case !st.enabled:
			blocked[code] = "Module disabled"
		default:
			if len(effective[code]) > 0 {
				blocked[code] = "Unavailable at this branch"
			}
		}
	}
	// Capture the authorized audit scope before switching to the preview hotel.
	canReadHistory := access.Has(s, "audit.view") && access.PermissionCoversHotel(s, "audit.view", scopeHotel) &&
		(s.Mode != access.ModePlatformManagement || scopeHotel == s.Hotel)
	s.Hotel = scopeHotel
	previewMenus, previewOps, e := buildAccessPreview(c, x, s, workspaceBlock, activePerm, wide, blocked)
	if e != nil {
		return nil, e
	}
	out := map[string]any{
		"can_assign_here":       access.PermissionCoversHotel(s, "roles.assign", scopeHotel),
		"can_revoke_here":       access.PermissionCoversHotel(s, "roles.revoke", scopeHotel),
		"can_assign_all":        access.PermissionTenantWide(s, "roles.assign"),
		"can_revoke_all":        access.PermissionTenantWide(s, "roles.revoke"),
		"member":                map[string]any{"id": id, "name": name, "email": email, "active": active},
		"assignments":           assignments,
		"grants":                grantRows,
		"inherited":             inheritedRaw,
		"effective":             effective,
		"effective_codes":       codes,
		"blocked":               blocked,
		"preview_menus":         previewMenus,
		"preview_ops":           previewOps,
		"finance":               access.FinancialPolicy(activePerm, access.SplitFinance(t)),
		"preview_readonly":      true,
		"scope_hotel_id":        scopeHotel,
		"workspace_block":       workspaceBlock,
		"can_manage_delegation": access.CanManageDelegation(s),
	}
	if op == "staff-preview" {
		preview := map[string]any{}
		for _, key := range []string{"member", "assignments", "effective", "effective_codes", "blocked", "preview_menus", "finance", "scope_hotel_id", "workspace_block", "preview_readonly"} {
			preview[key] = out[key]
		}
		return preview, nil
	}
	if canReadHistory {
		out["team_history"], e = database.List(c, x, `SELECT a.created_at,u.name actor,
        a.detail->'after'->'added' added,a.detail->'after'->'removed' removed
        FROM audit_logs a JOIN users u ON u.id=a.user_id
        WHERE a.tenant_id=$1 AND a.hotel_id=$2 AND a.detail->>'op'='team-roles'
        AND a.detail->'after'->>'user_id'=$3 AND a.result='success'
 AND `+access.HotelStaffAuditSQL+`
        ORDER BY a.id DESC LIMIT 20`, t, scopeHotel, id)
		if e != nil {
			return nil, e
		}
	}
	if access.CanManageDelegation(s) {
		out["delegations"], e = database.List(c, x, sqlDelegationsForUser, t, id, nil)
	} else if (access.Has(s, "roles.assign") || access.Has(s, "roles.revoke")) && id != s.User.ID {
		owner, err := access.HasOwnerAssignment(c, x, t, s.User.ID)
		if err != nil {
			return nil, err
		}
		if owner {
			codes := map[string]bool{}
			for code := range s.ScopeByPerm {
				if access.PermissionCoversHotel(s, code, scopeHotel) {
					codes[code] = true
				}
			}
			out["owner_authority"] = codes
		}
		var allowed []map[string]any
		raw, err := database.List(c, x, sqlDelegationsForUser, t, s.User.ID, id)
		if err != nil {
			return nil, err
		}
		if err = json.Unmarshal(raw, &allowed); err != nil {
			return nil, err
		}
		delegations := allowed[:0]
		for _, rule := range allowed {
			code, _ := rule["permission_code"].(string)
			hotel, _ := rule["hotel_id"].(string)
			capability := "roles.assign"
			if rule["action"] == "revoke" {
				capability = "roles.revoke"
			}
			if access.CanDelegateAt(s, id, code, hotel, capability) {
				delegations = append(delegations, rule)
			}
		}
		out["allowed_delegations"] = delegations
	}
	return out, e
}

type moduleState struct {
	ready, enabled, entitled bool
}

func loadPermissionModuleState(c context.Context, x pgx.Tx, tenant, hotel string) (map[string]*moduleState, error) {
	rs, err := x.Query(c, sqlPermissionModuleState, tenant, hotel)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	out := map[string]*moduleState{}
	for rs.Next() {
		var code, mod string
		var ready, enabled, entitled bool
		if err = rs.Scan(&code, &mod, &ready, &enabled, &entitled); err != nil {
			return nil, err
		}
		out[code] = &moduleState{ready: ready, enabled: enabled, entitled: entitled}
	}
	return out, rs.Err()
}

func buildAccessPreview(c context.Context, x pgx.Tx, s access.Scope, workspaceBlock string, perm, wide map[string]bool, blocked map[string]string) ([]map[string]any, []map[string]any, error) {
	rows, err := navigation.LoadMenus(c, x, s.Tenant, s.Hotel, s.LanguageHeader)
	if err != nil {
		return nil, nil, err
	}
	visibleMenus := map[string]bool{}
	for _, menu := range navigation.FilterMenus(rows, perm, false) {
		visibleMenus[menu["code"].(string)] = true
	}
	menus := make([]map[string]any, 0, len(rows))
	for _, m := range rows {
		code, _ := m["code"].(string)
		p, _ := m["permission_code"].(string)
		route, _ := m["route"].(string)
		visible := m["visible"] == true
		modReady := m["module_ready"] == true
		modEnabled := m["module_enabled"] == true
		modEntitled := m["module_entitled"] == true
		status := "hidden"
		reason := "Menu hidden"
		switch {
		case workspaceBlock != "":
			status, reason = "denied", workspaceBlock
		case !modReady:
			status, reason = "unavailable", "Module not ready"
		case !modEntitled:
			status, reason = "unavailable", "Module not entitled"
		case !modEnabled:
			status, reason = "unavailable", "Module disabled"
		case !navigation.MenuPermitted(m, perm):
			status, reason = "denied", "No permission"
			if msg, ok := blocked[p]; ok {
				reason = msg
			}
		case !visible:
			status, reason = "hidden", "Menu hidden by business settings"
		case !visibleMenus[code]:
			status, reason = "hidden", "Parent menu unavailable"
		default:
			status, reason = "visible", "Shown in navigation"
		}
		menus = append(menus, map[string]any{
			"code": code, "title": m["title"], "route": route, "parent_code": m["parent_code"],
			"permission_code": p, "status": status, "reason": reason,
		})
	}
	// Mirror server/operations.go authorization (single permission or anyOf).
	ops := []map[string]any{
		previewOpAny("GET rates", []string{"rates.view", "rooms.view"}, perm, blocked),
		previewOpAny("GET room-types", []string{"room_types.view", "rooms.view", "rates.view", "rates.update"}, perm, blocked),
		previewOpAny("POST rates", []string{"rates.update", "rates.create"}, perm, blocked),
		previewOp("POST rates-retire", "rates.update", perm, blocked),
		previewOp("GET rates-template", "rates.import", perm, blocked),
		previewOp("GET rates-import-errors", "rates.import", perm, blocked),
		previewOp("POST rates-import-preview", "rates.import", perm, blocked),
		previewOp("POST rates-import-commit", "rates.import", perm, blocked),
		previewOp("GET laundry-services", "laundry.view", perm, blocked),
		previewOp("POST laundry-services", "laundry.create", perm, blocked),
		previewOp("POST laundry-service-update", "laundry.update", perm, blocked),
		previewOp("POST laundry-service-status", "laundry.deactivate", perm, blocked),
		previewOpAny("POST rooms", []string{"rooms.create", "rooms.update", "rooms.deactivate"}, perm, blocked),
		previewOp("GET folios", "folios.view", perm, blocked),
		previewOp("POST charge", "folios.charge", perm, blocked),
		previewOp("POST reverse", "folios.reverse", perm, blocked),
		previewOp("POST payment", "payments.collect", perm, blocked),
		previewOp("POST refund-credit", "payments.refund", perm, blocked),
		previewOp("POST night-audit", "night_audit.close", perm, blocked),
	}
	for _, config := range []struct{ operation, code string }{
		{"POST module", "modules.manage"}, {"POST menu", "menus.manage"},
	} {
		operation := previewOp(config.operation, config.code, perm, blocked)
		if operation["allowed"] == true && !wide[config.code] {
			operation["allowed"] = false
			operation["reason"] = "Business-wide authority required"
		}
		ops = append(ops, operation)
	}
	if workspaceBlock != "" {
		for _, operation := range ops {
			operation["reason"] = workspaceBlock
		}
	}
	return menus, ops, nil
}

func previewOp(label, code string, perm map[string]bool, blocked map[string]string) map[string]any {
	return previewOpAny(label, []string{code}, perm, blocked)
}

func previewOpAny(label string, codes []string, perm map[string]bool, blocked map[string]string) map[string]any {
	for _, code := range codes {
		if perm[code] {
			return map[string]any{
				"operation":  label,
				"permission": strings.Join(codes, " | "),
				"allowed":    true,
				"reason":     "Allowed",
			}
		}
	}
	reason := "Denied (no permission)"
	for _, code := range codes {
		if msg, ok := blocked[code]; ok {
			reason = "Denied (" + msg + ")"
			break
		}
	}
	return map[string]any{
		"operation":  label,
		"permission": strings.Join(codes, " | "),
		"allowed":    false,
		"reason":     reason,
	}
}

func PostUserGrant(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	userID := b.S("user_id")
	code := strings.TrimSpace(b.S("permission_code"))
	reason := strings.TrimSpace(b.S("reason"))
	hotelID := grantHotel(b)
	if userID == "" || code == "" {
		return nil, httpx.Bad("Member and permission are required.")
	}
	if len(reason) < 3 {
		return nil, httpx.Bad("Provide a short reason for this grant.")
	}
	if err := database.LockTenant(c, x, t); err != nil {
		return nil, err
	}
	if err := access.RequireDelegation(c, x, s, userID, code, hotelID, "roles.assign", "grant"); err != nil {
		return nil, err
	}
	if err := validateGrantDestination(c, x, t, code, hotelID); err != nil {
		return nil, err
	}
	var ok bool
	if e := x.QueryRow(c, sqlMembershipActive, t, userID).Scan(&ok); e != nil {
		return nil, e
	}
	if !ok {
		return nil, httpx.Bad("Member was not found or is inactive.")
	}
	var grantID string
	var version int
	e := x.QueryRow(c, sqlGrantInsert, t, userID, code, hotelID, s.User.ID, reason).Scan(&grantID, &version)
	if e != nil {
		var pgErr *pgconn.PgError
		if errors.As(e, &pgErr) && pgErr.Code == "23505" && pgErr.ConstraintName == "user_permission_grants_active_uq" {
			return nil, httpx.Conflict("An active grant already exists for this member, permission and scope.")
		}
		return nil, e
	}
	return grantResult(grantID, userID, code, hotelID, reason, version, true), nil
}

func validateGrantDestination(c context.Context, x pgx.Tx, tenant, code, hotel string) error {
	if hotel != "" && (code == "admin.manage" || code == "audit.view") {
		return httpx.Bad("This permission can only be granted business-wide.")
	}
	var ok bool
	if err := x.QueryRow(c, sqlPermissionAvailable, tenant, code, hotel).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return httpx.Bad("This permission is unknown or its module is unavailable.")
	}
	if hotel != "" {
		if err := x.QueryRow(c, sqlHotelOK, tenant, hotel).Scan(&ok); err != nil {
			return err
		}
		if !ok {
			return httpx.Bad("Hotel was not found or is inactive.")
		}
	}
	return nil
}

func PostUserGrantRevoke(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	id := b.S("id")
	reason := strings.TrimSpace(b.S("reason"))
	if id == "" {
		return nil, httpx.Bad("Grant id is required.")
	}
	if len(reason) < 3 {
		return nil, httpx.Bad("Provide a short reason for this revocation.")
	}
	expected, err := strconv.Atoi(b.N("expected_version"))
	if err != nil || expected <= 0 {
		return nil, httpx.Bad("A valid expected_version is required.")
	}
	if err := database.LockTenant(c, x, t); err != nil {
		return nil, err
	}
	var userID, code, hotelID string
	var version int
	var revoked bool
	e := x.QueryRow(c, sqlGrantGet, t, id).Scan(&userID, &code, &hotelID, &version, &revoked)
	if errors.Is(e, pgx.ErrNoRows) {
		return nil, httpx.Bad("Grant was not found.")
	}
	if e != nil {
		return nil, e
	}
	if err := access.RequireDelegation(c, x, s, userID, code, hotelID, "roles.revoke", "revoke"); err != nil {
		return nil, err
	}
	if revoked || expected != version {
		return nil, httpx.Conflict("Grant changed concurrently. Refresh and try again.")
	}
	version, e = revokeGrant(c, x, s, id, expected, reason)
	if e != nil {
		return nil, e
	}
	return grantResult(id, userID, code, hotelID, reason, version, false), nil
}

func revokeGrant(c context.Context, x pgx.Tx, s access.Scope, id string, expected int, reason string) (int, error) {
	var version int
	err := x.QueryRow(c, sqlGrantRevoke, s.Tenant, id, s.User.ID, expected, reason).Scan(&version)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, httpx.Conflict("Grant changed concurrently. Refresh and try again.")
	}
	return version, err
}

func grantResult(id, userID, code, hotelID, reason string, version int, active bool) map[string]any {
	before := map[string]any{"active": !active}
	if !active {
		before["version"] = version - 1
	}
	return map[string]any{
		"ok": true, "id": id, "version": version, "reason": reason, "hotel_id": hotelID,
		"before": before,
		"after": map[string]any{
			"user_id": userID, "permission_code": code, "hotel_id": hotelID,
			"active": active, "version": version, "reason": reason,
		},
	}
}
