package settings

import (
	"context"
	"os"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/members"
	"hms.local/backend/internal/navigation"
	"hms.local/backend/internal/request"
)

func GetSettings(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	canManageMenus := access.PermissionTenantWide(s, "menus.manage")
	out := map[string]any{
		"can_manage_menus":   canManageMenus,
		"can_manage_modules": access.PermissionTenantWide(s, "modules.manage"),
	}
	var installed bool
	if err := x.QueryRow(c, "SELECT to_regclass('staff_editor_release') IS NOT NULL").Scan(&installed); err != nil {
		return nil, err
	}
	enabled := os.Getenv("HMS_ENV") != "production"
	if installed {
		if err := x.QueryRow(c, "SELECT EXISTS(SELECT FROM staff_editor_release WHERE enabled OR pilot=$1::uuid)", s.Hotel).Scan(&enabled); err != nil {
			return nil, err
		}
	}
	out["can_edit_roles"] = access.CanEditRoles(s)
	out["staff_editor"] = enabled
	add := func(key, q string, allowed bool, args ...any) error {
		if !allowed {
			out[key] = []any{}
			return nil
		}
		v, e := database.List(c, x, q, args...)
		if e != nil {
			return e
		}
		out[key] = v
		return nil
	}
	legacyAdmin := s.Mode == access.ModePlatformManagement && access.Has(s, "admin.manage") && access.PermissionTenantWide(s, "admin.manage")
	if e := add("modules", sqlGetSettingsSelect, legacyAdmin || access.Has(s, "modules.view") || access.Has(s, "modules.manage"), t, s.Hotel); e != nil {
		return nil, e
	}
	if e := add("menus", navigation.MenuRowsSQL, legacyAdmin || access.Has(s, "menus.view") || access.Has(s, "menus.manage"), t); e != nil {
		return nil, e
	}
	if e := add("menu_icons", sqlMenuIcons, canManageMenus); e != nil {
		return nil, e
	}
	if e := add("roles", sqlGetSettingsSelect3, legacyAdmin || access.Has(s, "roles.view") || access.Has(s, "roles.create") || access.Has(s, "roles.update"), t, s.Hotel); e != nil {
		return nil, e
	}
	canChangeMemberStatus := access.PermissionTenantWide(s, "members.deactivate")
	if e := add("members", sqlGetSettingsSelect4, legacyAdmin || access.Has(s, "members.view") || access.Has(s, "members.create"), t, canChangeMemberStatus, access.CanManageDelegation(s)); e != nil {
		return nil, e
	}
	canAssignments := legacyAdmin || access.Has(s, "members.view") || access.Has(s, "roles.assign") || access.Has(s, "roles.revoke")
	out["can_view_assignments"] = canAssignments
	wideAssignments := legacyAdmin || access.PermissionTenantWide(s, "roles.assign") || access.PermissionTenantWide(s, "roles.revoke") || access.PermissionTenantWide(s, "members.view")
	out["all_branch_assignments"] = canAssignments && wideAssignments
	if access.Has(s, "audit.view") && (canAssignments || access.Has(s, "roles.view") || access.Has(s, "staff.manage")) {
		platform := s.Mode == access.ModePlatformManagement
		if e := add("access_history", sqlStaffHistory, true, t, s.Hotel, !platform && access.PermissionTenantWide(s, "audit.view"), platform); e != nil {
			return nil, e
		}
	}
	if wideAssignments {
		if e := add("assignments", sqlGetSettingsSelect5, canAssignments, t); e != nil {
			return nil, e
		}
	} else if e := add("assignments", sqlGetSettingsSelect5Hotel, canAssignments, t, s.Hotel); e != nil {
		return nil, e
	}
	canHotels := legacyAdmin || access.Has(s, "hotels.view") || access.Has(s, "hotels.update")
	wideHotels := legacyAdmin || access.PermissionTenantWide(s, "hotels.view") || access.PermissionTenantWide(s, "hotels.update")
	if wideHotels {
		if e := add("hotels", sqlGetSettingsSelect6, canHotels, t); e != nil {
			return nil, e
		}
	} else if e := add("hotels", sqlGetSettingsSelect6Hotel, canHotels, t, s.Hotel); e != nil {
		return nil, e
	}
	canSeePermissions := legacyAdmin || access.Has(s, "roles.view") || access.Has(s, "roles.create") || access.Has(s, "roles.update")
	if canSeePermissions {
		v, e := database.List(c, x, access.PermissionChoices, t, s.Hotel, nil, access.SplitFinance(t))
		if e != nil {
			return nil, e
		}
		out["permissions"] = v
	} else {
		out["permissions"] = []any{}
	}
	if access.CanManageDelegation(s) && access.Has(s, "roles.create") {
		choices, err := members.StaffChoices(c, x, s)
		if err != nil {
			return nil, err
		}
		out["staff_choices"] = choices
	}
	if access.Has(s, "staff.manage") {
		staff, err := members.Directory(c, x, s)
		if err != nil {
			return nil, err
		}
		out["staff_directory"] = staff
	}
	return out, nil
}

const sqlStaffHistory = `SELECT a.created_at, u.name actor, a.action, h.name hotel, a.result,
 CASE WHEN a.action='role' AND a.result='success' THEN a.detail->'after'->>'title' END AS role_title,
 CASE WHEN a.action='role' AND a.result='success' THEN a.detail->'before'->'permissions' END AS previous_permissions,
 CASE WHEN a.action='role' AND a.result='success' THEN a.detail->'after'->'permissions' END AS saved_permissions
 FROM audit_logs a JOIN users u ON u.id=a.user_id
 LEFT JOIN hotels h ON h.tenant_id=a.tenant_id AND h.id=a.hotel_id
 WHERE a.tenant_id=$1 AND ($3::boolean OR a.hotel_id=$2)
 AND ($4::boolean OR ` + access.HotelStaffAuditSQL + `)
 AND a.action IN ('role','role-access','member','assignment','revoke','team-roles','user-grant','user-grant-revoke','user-grant-reset','user-delegation','staff-member','staff-role')
 ORDER BY a.id DESC LIMIT 100`
