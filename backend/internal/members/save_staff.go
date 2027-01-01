package members

import (
	"context"
	"errors"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/auth"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func SaveStaff(ctx context.Context, tx pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	level, err := staffLock(ctx, tx, s)
	if err != nil {
		return nil, err
	}
	t, id, name := s.Tenant, b.S("id"), b.S("name")
	var before any
	var old staffUser
	if id != "" {
		if strings.EqualFold(id, s.User.ID) {
			return nil, httpx.Denied()
		}
		if _, err = tx.Exec(ctx, "SELECT 1 FROM memberships WHERE tenant_id=$1 AND user_id::text=$2 FOR UPDATE", t, id); err != nil {
			return nil, err
		}
		users, err := staffList(ctx, tx, s, level, id)
		if err != nil {
			return nil, err
		}
		if len(users) != 1 || !users[0].Editable {
			return nil, httpx.Denied()
		}
		old = users[0]
		if (string(b["expected_active"]) != "true" && string(b["expected_active"]) != "false") || old.Name != b.S("expected_name") || old.Active != b.B("expected_active") || !slices.Equal(old.Assignments, b.A("expected_assignments")) {
			return nil, httpx.Conflict("This employee changed. Reopen the staff list before saving.")
		}
		before = map[string]any{"name": old.Name, "active": old.Active, "sites": old.Sites, "roles": old.Titles}
		if _, ok := b["active"]; ok {
			if string(b["active"]) != "true" && string(b["active"]) != "false" {
				return nil, httpx.Bad("Choose a valid status.")
			}
			active := b.B("active")
			if active == old.Active {
				return nil, httpx.Conflict("This employee already has that status.")
			}
			if _, err = tx.Exec(ctx, sqlPostMemberActive, t, id, active); err != nil {
				return nil, err
			}
			verb := "Deactivated "
			if active {
				verb = "Reactivated "
			}
			return staffResult(id, old.Sites, before, map[string]any{"active": active, "summary": verb + old.Name}), nil
		}
		if !old.Active {
			return nil, httpx.Bad("Reactivate this employee before changing access.")
		}
	}
	if name == "" || len(name) > 120 {
		return nil, httpx.Bad("Enter the employee's full name.")
	}
	sites := b.A("hotel_ids")
	if _, specified := b["hotel_ids"]; !specified && id == "" {
		sites = []string{s.Hotel}
	}
	if len(sites) == 0 {
		return nil, httpx.Bad("Select at least one branch.")
	}
	slices.Sort(sites)
	if len(slices.Compact(slices.Clone(sites))) != len(sites) || level != "owner" && (len(sites) != 1 || sites[0] != s.Hotel) {
		return nil, httpx.Denied()
	}
	choices, err := catalog(ctx, tx, t, level)
	if err != nil {
		return nil, err
	}
	i := slices.IndexFunc(choices, func(r staffRole) bool { return r.Code == b.S("code") })
	if i < 0 {
		return nil, httpx.Denied()
	}
	r := choices[i]
	if !samePermissions(r.Permissions, b.A("permissions")) {
		return nil, httpx.Conflict("Role permissions changed. Review the role again.")
	}
	for _, site := range sites {
		var valid bool
		err = tx.QueryRow(ctx, `SELECT NOT EXISTS(
 SELECT FROM permissions p JOIN modules m ON m.code=p.module_code
 LEFT JOIN tenant_modules tm ON tm.tenant_id=h.tenant_id AND tm.module_code=m.code
 WHERE p.code=ANY($3::text[]) AND (NOT coalesce(m.ready AND tm.enabled AND tm.entitled,false)
 OR coalesce(to_jsonb(h)->'disabled_modules','[]'::jsonb) ? m.code))
 FROM hotels h WHERE h.tenant_id=$1 AND h.id::text=$2 AND h.active FOR SHARE`, t, site, r.Permissions).Scan(&valid)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, httpx.Denied()
		}
		if err != nil {
			return nil, err
		}
		if !valid {
			return nil, httpx.Bad("A required service is disabled at a selected branch. Review Services or choose another role.")
		}
	}
	// Preserve the exact assignment when editing an employee. The directory
	// has already checked template permissions and restricted shared accounts.
	var roleID string
	if len(old.Codes) == 1 && len(old.Links) > 0 && (old.Codes[0] == r.Code || old.Codes[0] == "STAFF_"+r.Code) {
		roleID = old.Links[0].RoleID
		// Lock the existing role before applying its permissions to any new branch.
		err = tx.QueryRow(ctx, `SELECT title FROM roles WHERE tenant_id=$1 AND id=$2 AND code=$3 AND NOT system_role FOR UPDATE`, t, roleID, old.Codes[0]).Scan(&r.Title)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, httpx.Conflict("This role changed. Refresh the staff list.")
		}
		if err != nil {
			return nil, err
		}
		var current []string
		if err = tx.QueryRow(ctx, `SELECT ARRAY(SELECT permission_code FROM role_permissions WHERE tenant_id=$1 AND role_id=$2)`, t, roleID).Scan(&current); err != nil {
			return nil, err
		}
		if !samePermissions(current, r.Permissions) {
			return nil, httpx.Conflict("Role permissions changed. Review the role again.")
		}
	} else {
		roleID, err = ensureRole(ctx, tx, t, r)
		if err != nil {
			return nil, err
		}
	}
	verb := "Updated "
	if id == "" {
		if err = auth.ValidateUser(b); err != nil {
			return nil, err
		}
		err = tx.QueryRow(ctx, `INSERT INTO users(email,name,password_hash,must_change_password) VALUES(lower($1),$2,crypt($3,gen_salt('bf',12)),true) RETURNING id::text`, b.S("email"), name, b.S("password")).Scan(&id)
		if err != nil {
			return nil, err
		}
		if _, err = tx.Exec(ctx, sqlPostMemberInsert2, t, id, name); err != nil {
			return nil, err
		}
		verb = "Added "
	} else {
		if _, err = tx.Exec(ctx, sqlPostMemberUpdateName, t, id, name); err != nil {
			return nil, err
		}
		if _, err = tx.Exec(ctx, `DELETE FROM assignments WHERE tenant_id=$1 AND user_id=$2 AND id::text=ANY($3::text[])
 AND (role_id<>$4 OR NOT hotel_id::text=ANY($5::text[]))`, t, id, old.Assignments, roleID, sites); err != nil {
			return nil, err
		}
	}
	for _, site := range sites {
		if _, err = tx.Exec(ctx, `INSERT INTO assignments(tenant_id,user_id,role_id,hotel_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`, t, id, roleID, site); err != nil {
			return nil, err
		}
	}
	return staffResult(id, sites, before, map[string]any{"role_id": roleID, "summary": verb + name + " · " + r.Title}), nil
}

func staffResult(id string, sites []string, before any, after map[string]any) map[string]any {
	hotel := ""
	if len(sites) == 1 {
		hotel = sites[0]
	}
	after["sites"] = sites
	after["user_id"] = id
	return map[string]any{"id": id, "hotel_id": hotel, "before": before, "after": after}
}
