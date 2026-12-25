package members

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/auth"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func PostMember(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	id := b.S("id")
	if id != "" {
		if _, check := b["expected_name"]; check {
			var current string
			var active bool
			err := x.QueryRow(c, `SELECT coalesce(nullif(m.display_name,''),u.name),m.active
            FROM memberships m JOIN users u ON u.id=m.user_id
            WHERE m.tenant_id=$1 AND m.user_id=$2 FOR UPDATE OF m`, t, id).Scan(&current, &active)
			if err != nil {
				return nil, err
			}
			if current != b.S("expected_name") || active != b.B("expected_active") {
				return nil, httpx.Conflict("This account changed. Refresh before making changes.")
			}
		}
		if _, ok := b["active"]; ok {
			if !access.PermissionTenantWide(s, "members.deactivate") {
				return nil, httpx.Denied()
			}
			if err := database.LockTenant(c, x, t); err != nil {
				return nil, err
			}
			active := b.B("active")
			if !active {
				if err := access.KeepActiveOwner(c, x, t, access.OwnerRemoval{MemberID: id}); err != nil {
					return nil, err
				}
			} else if !access.CanManageDelegation(s) {
				owner, err := access.HasOwnerAssignment(c, x, t, id)
				if err != nil {
					return nil, err
				}
				if owner {
					return nil, httpx.Denied()
				}
			}
			return database.Exec(c, x, sqlPostMemberActive, t, id, active)
		}
		if !access.Has(s, "members.update") {
			return nil, httpx.Denied()
		}
		name := strings.TrimSpace(b.S("name"))
		if name == "" {
			return nil, httpx.Bad("Name is required.")
		}
		var before string
		_ = x.QueryRow(c, sqlMemberBeforeName, t, id).Scan(&before)
		if _, e := database.Exec(c, x, sqlPostMemberUpdateName, t, id, name); e != nil {
			return nil, e
		}
		return map[string]any{
			"ok": true, "id": id, "name": name,
			"before": map[string]any{"name": before},
			"after":  map[string]any{"name": name},
		}, nil
	}
	if !access.Has(s, "members.create") && !access.Has(s, "admin.manage") {
		return nil, httpx.Denied()
	}
	if e := auth.ValidateUser(b); e != nil {
		return nil, e
	}
	name := strings.TrimSpace(b.S("name"))
	var uid string
	e := x.QueryRow(c, sqlPostMemberInsert, strings.ToLower(b.S("email")), name, b.S("password")).Scan(&uid)
	if e != nil {
		return nil, e
	}
	return database.Exec(c, x, sqlPostMemberInsert2, t, uid, name)
}
