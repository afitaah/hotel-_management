package members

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

type staffRole struct {
	Code        string   `json:"code"`
	Title       string   `json:"title"`
	Permissions []string `json:"permissions"`
}

// Never infer authority from a title. A changed template cannot silently
// delegate additional permissions. Counter staff do not receive reversal rights.
var standard = []staffRole{
	{"RECEPTIONIST", "Receptionist", strings.Fields("dashboard.view rooms.view room_types.view guests.view guests.create reservations.view reservations.create reservations.cancel stays.check_in stays.extend stays.check_out folios.view")},
	{"CASHIER", "Cashier", strings.Fields("dashboard.view guests.view reservations.view folios.view folios.charge payments.collect")},
	{"HOUSEKEEPING", "Housekeeping", []string{"housekeeping.view"}},
	{"NIGHT_AUDITOR", "Night Auditor", strings.Fields("dashboard.view rooms.view reservations.view folios.view night_audit.view night_audit.close")},
	{"HOTEL_MANAGER", "Hotel Manager", strings.Fields("expenses.view expenses.create dashboard.view rooms.view room_types.view rates.view guests.view guests.create reservations.view reservations.create reservations.cancel stays.check_in stays.extend stays.check_out folios.view payments.collect housekeeping.view night_audit.view")},
}

func allowedPermissions() []string {
	var all []string
	for _, r := range standard {
		all = append(all, r.Permissions...)
	}
	slices.Sort(all)
	return slices.Compact(all)
}

func samePermissions(a, b []string) bool {
	a = slices.Clone(a)
	b = slices.Clone(b)
	slices.Sort(a)
	slices.Sort(b)
	return slices.Equal(a, b)
}

func safeCustom(p []string) bool {
	allowed := allowedPermissions()
	for _, code := range p {
		if !slices.Contains(allowed, code) {
			return false
		}
	}
	return len(p) > 0
}

// Only the original seven-permission factory role predates the safer staff
// template. Never create a second cashier alongside a Platform customization.
func factoryCashier(role staffRole, permissions []string) bool {
	return samePermissions(permissions, append(slices.Clone(role.Permissions), "folios.reverse"))
}

func catalog(ctx context.Context, tx pgx.Tx, t, level string) ([]staffRole, error) {
	result := slices.Clone(standard)
	var cashierPermissions []string
	err := tx.QueryRow(ctx, `SELECT ARRAY(SELECT permission_code FROM role_permissions WHERE tenant_id=r.tenant_id AND role_id=r.id)
 FROM roles r WHERE r.tenant_id=$1 AND r.code='CASHIER'
 AND NOT EXISTS (SELECT FROM roles WHERE tenant_id=r.tenant_id AND code='STAFF_CASHIER')`, t).Scan(&cashierPermissions)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}
	if err == nil {
		result = slices.DeleteFunc(result, func(r staffRole) bool {
			return r.Code == "CASHIER" && !samePermissions(cashierPermissions, r.Permissions) && !factoryCashier(r, cashierPermissions)
		})
	}
	if level != "owner" {
		return result[:len(result)-1], nil
	}
	rows, err := tx.Query(ctx, `SELECT r.code,r.title,array_agg(p.permission_code ORDER BY p.permission_code)
 FROM roles r JOIN role_permissions p ON p.tenant_id=r.tenant_id AND p.role_id=r.id
 WHERE r.tenant_id=$1 AND NOT r.system_role AND starts_with(r.code,'STAFF_CUSTOM_APPROVED_')
 GROUP BY r.id ORDER BY r.title`, t)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var role staffRole
		if err = rows.Scan(&role.Code, &role.Title, &role.Permissions); err != nil {
			return nil, err
		}
		if safeCustom(role.Permissions) {
			result = append(result, role)
		}
	}
	return result, rows.Err()
}

// Keep each branch paired with its actual role, even when two roles use the same template.
type staffLink struct {
	RoleID          string `json:"role_id"`
	Title           string `json:"title"`
	HotelID         string `json:"hotel_id"`
	Protected       bool   `json:"protected"`
	PermissionCount int    `json:"permission_count"`
}

type staffUser struct {
	Links       []staffLink `json:"links"`
	ID          string      `json:"id"`
	Name        string      `json:"name"`
	Email       string      `json:"email"`
	Active      bool        `json:"active"`
	Assignments []string    `json:"assignments"`
	Sites       []string    `json:"sites"`
	Codes       []string    `json:"codes"`
	Titles      []string    `json:"titles"`
	Protected   bool        `json:"protected"`
	Editable    bool        `json:"editable"`
}

// Restrict manager reads before returning any member data. Shared accounts
// are visible only at their own branch and cannot be edited by a manager.
func staffList(ctx context.Context, tx pgx.Tx, s access.Scope, level, id string) ([]staffUser, error) {
	rows, err := tx.Query(ctx, `SELECT m.user_id::text,coalesce(nullif(m.display_name,''),u.name),u.email,m.active,
 coalesce((SELECT jsonb_agg(jsonb_build_object('role_id',r.id,'title',r.title,'hotel_id',coalesce(a.hotel_id::text,''),
 'protected',r.system_role,'permission_count',(SELECT count(*) FROM role_permissions p WHERE p.tenant_id=r.tenant_id AND p.role_id=r.id))
 ORDER BY r.title,r.id,a.hotel_id) FROM assignments a JOIN roles r ON r.id=a.role_id AND r.tenant_id=a.tenant_id
 WHERE a.tenant_id=m.tenant_id AND a.user_id=m.user_id),'[]'::jsonb),
 ARRAY(SELECT a.id::text FROM assignments a WHERE a.tenant_id=m.tenant_id AND a.user_id=m.user_id ORDER BY a.id),
 ARRAY(SELECT DISTINCT coalesce(a.hotel_id::text,'') FROM assignments a WHERE a.tenant_id=m.tenant_id AND a.user_id=m.user_id ORDER BY 1),
 ARRAY(SELECT DISTINCT coalesce(r.code,'') FROM assignments a JOIN roles r ON r.id=a.role_id WHERE a.tenant_id=m.tenant_id AND a.user_id=m.user_id ORDER BY 1),
 ARRAY(SELECT DISTINCT r.title FROM assignments a JOIN roles r ON r.id=a.role_id WHERE a.tenant_id=m.tenant_id AND a.user_id=m.user_id ORDER BY 1),
 ARRAY(SELECT DISTINCT p.permission_code FROM assignments a JOIN role_permissions p ON p.role_id=a.role_id AND p.tenant_id=a.tenant_id WHERE a.tenant_id=m.tenant_id AND a.user_id=m.user_id),
 (EXISTS(SELECT FROM assignments a JOIN roles r ON r.id=a.role_id WHERE a.tenant_id=m.tenant_id AND a.user_id=m.user_id AND (r.system_role OR a.hotel_id IS NULL))
 OR EXISTS(SELECT FROM user_permission_grants g WHERE g.tenant_id=m.tenant_id AND g.user_id=m.user_id AND g.revoked_at IS NULL)
 OR EXISTS(SELECT FROM user_delegations d WHERE d.tenant_id=m.tenant_id AND m.user_id IN(d.delegate_user_id,d.recipient_user_id)))
 FROM memberships m JOIN users u ON u.id=m.user_id
 WHERE m.tenant_id=$1 AND u.active AND NOT u.platform_admin AND ($4='' OR m.user_id::text=$4)
 AND ($2 OR EXISTS(SELECT FROM assignments a WHERE a.tenant_id=m.tenant_id AND a.user_id=m.user_id AND a.hotel_id=$3))
 ORDER BY 2,1`, s.Tenant, level == "owner", s.Hotel, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []staffUser{}
	for rows.Next() {
		var u staffUser
		var permissions []string
		if err = rows.Scan(&u.ID, &u.Name, &u.Email, &u.Active, &u.Links, &u.Assignments, &u.Sites, &u.Codes, &u.Titles, &permissions, &u.Protected); err != nil {
			return nil, err
		}
		u.Editable = !u.Protected && u.ID != s.User.ID && len(u.Codes) <= 1 && len(u.Assignments) == len(u.Sites)
		if level != "owner" && len(u.Sites) != 1 {
			u.Editable = false
		}
		for _, code := range u.Codes {
			ok := level == "owner" && strings.HasPrefix(code, "STAFF_CUSTOM_APPROVED_") && safeCustom(permissions)
			for _, r := range standard {
				if (code == r.Code || code == "STAFF_"+r.Code) && (level == "owner" || r.Code != "HOTEL_MANAGER") {
					ok = samePermissions(permissions, r.Permissions)
				}
			}
			if !ok {
				u.Editable = false
			}
		}
		if !u.Editable && level != "owner" {
			continue
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

func CanPreview(ctx context.Context, tx pgx.Tx, s access.Scope, user, hotel string) error {
	level, err := access.StaffAuthority(ctx, tx, s)
	if err != nil {
		return err
	}
	if user == "" || level == "" || (level != "owner" && hotel != s.Hotel) {
		return httpx.Denied()
	}
	people, err := staffList(ctx, tx, s, level, user)
	if err != nil {
		return err
	}
	if len(people) != 1 {
		return httpx.Denied()
	}
	return nil
}

func StaffChoices(ctx context.Context, tx pgx.Tx, s access.Scope) (any, error) {
	return database.List(ctx, tx, access.PermissionChoices, s.Tenant, s.Hotel, allowedPermissions(), access.SplitFinance(s.Tenant))
}

func Directory(ctx context.Context, tx pgx.Tx, s access.Scope) (any, error) {
	level, err := access.StaffAuthority(ctx, tx, s)
	if err != nil {
		return nil, err
	}
	if level == "" {
		return nil, httpx.Denied()
	}
	list, err := staffList(ctx, tx, s, level, "")
	if err != nil {
		return nil, err
	}
	roles, err := catalog(ctx, tx, s.Tenant, level)
	if err != nil {
		return nil, err
	}
	hotels, err := database.List(ctx, tx, `SELECT id,name FROM hotels WHERE tenant_id=$1 AND active AND ($2 OR id=$3) ORDER BY name`, s.Tenant, level == "owner", s.Hotel)
	if err != nil {
		return nil, err
	}
	perms, err := database.List(ctx, tx, access.PermissionChoices, s.Tenant, s.Hotel, allowedPermissions(), access.SplitFinance(s.Tenant))
	if err != nil {
		return nil, err
	}
	history, err := database.List(ctx, tx, `SELECT a.created_at,u.name actor,a.detail->'after'->>'summary' summary FROM audit_logs a JOIN users u ON u.id=a.user_id
 WHERE a.tenant_id=$1 AND (a.hotel_id=$2 OR $3) AND a.action IN ('staff-member','staff-role') AND `+access.HotelStaffAuditSQL+` ORDER BY a.id DESC LIMIT 100`, s.Tenant, s.Hotel, level == "owner")
	return map[string]any{"level": level, "people": list, "roles": roles, "hotels": hotels, "permissions": perms, "history": history}, err
}

func staffLock(ctx context.Context, tx pgx.Tx, s access.Scope) (string, error) {
	if err := database.LockTenant(ctx, tx, s.Tenant); err != nil {
		return "", err
	}
	if _, err := tx.Exec(ctx, "SELECT 1 FROM memberships WHERE tenant_id=$1 AND user_id=$2 FOR UPDATE", s.Tenant, s.User.ID); err != nil {
		return "", err
	}
	level, err := access.StaffAuthority(ctx, tx, s)
	if err == nil && level == "" {
		err = httpx.Denied()
	}
	return level, err
}

func insertRole(ctx context.Context, tx pgx.Tx, t string, r staffRole) (string, error) {
	var id string
	err := tx.QueryRow(ctx, `INSERT INTO roles(tenant_id,title,code,system_role) VALUES($1,$2,coalesce(nullif($3,''),'STAFF_CUSTOM_APPROVED_'||gen_random_uuid()::text),false) RETURNING id::text`, t, r.Title, r.Code).Scan(&id)
	if err != nil {
		return "", err
	}
	_, err = tx.Exec(ctx, `INSERT INTO role_permissions(tenant_id,role_id,permission_code) SELECT $1,$2,unnest($3::text[])`, t, id, r.Permissions)
	return id, err
}

func CreateStaffRole(ctx context.Context, tx pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	if !access.CanManageDelegation(s) || !access.Has(s, "roles.create") {
		return nil, httpx.Denied()
	}
	title, p := b.S("title"), b.A("permissions")
	if title == "" || len(title) > 80 || !safeCustom(p) {
		return nil, httpx.Bad("Choose a role name and eligible hotel permissions.")
	}
	for _, r := range standard {
		if strings.EqualFold(title, r.Title) {
			return nil, httpx.Bad("Choose a different role name.")
		}
	}
	for _, reserved := range []string{"admin", "owner", "platform", "manager"} {
		if strings.Contains(strings.ToLower(title), reserved) {
			return nil, httpx.Bad("Use a staff role name without protected titles.")
		}
	}
	id, err := insertRole(ctx, tx, s.Tenant, staffRole{"", title, p})
	return map[string]any{"id": id, "after": map[string]any{"summary": "Created role " + title, "permissions": p}}, err
}

// Reuse an exact template. Never overwrite a customized or more powerful role.
func ensureRole(ctx context.Context, tx pgx.Tx, t string, role staffRole) (string, error) {
	var id string
	codes := []string{role.Code, "STAFF_" + role.Code}
	if role.Code == "HOUSEKEEPING" {
		codes = codes[1:]
	}
	allowCreate := true
	for _, code := range codes {
		var perms []string
		err := tx.QueryRow(ctx, `SELECT r.id::text,ARRAY(SELECT permission_code FROM role_permissions WHERE role_id=r.id)
 FROM roles r WHERE r.tenant_id=$1 AND r.code=$2 AND NOT r.system_role FOR UPDATE`, t, code).Scan(&id, &perms)
		if err == nil && samePermissions(perms, role.Permissions) {
			return id, nil
		}
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return "", err
		}
		if strings.HasPrefix(role.Code, "STAFF_CUSTOM_") {
			break
		}
		if errors.Is(err, pgx.ErrNoRows) {
			if !allowCreate {
				break
			}
			var used bool
			if err = tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM roles WHERE tenant_id=$1 AND lower(title)=lower($2))", t, role.Title).Scan(&used); err != nil {
				return "", err
			}
			if used {
				role.Title += " (staff)"
			}
			role.Code = code
			return insertRole(ctx, tx, t, role)
		}
		if code == "CASHIER" {
			allowCreate = factoryCashier(role, perms)
		}
		if role.Code == "HOTEL_MANAGER" {
			break
		}
	}
	return "", httpx.Conflict("The role was customized. Ask the platform administrator to review it.")
}
