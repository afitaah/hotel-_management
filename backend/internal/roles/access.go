package roles

import (
	"context"
	"encoding/json"
	"slices"

	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

// Only view permissions are editable here. Operational and administrative
// permissions are preserved verbatim from the locked role.
var pageCodes = []string{"dashboard.view", "expenses.view", "rooms.view", "rates.view", "guests.view", "reservations.view", "folios.view", "housekeeping.view", "night_audit.view", "laundry.view"}

func field(v any) json.RawMessage {
	raw, _ := json.Marshal(v)
	return raw
}

func sameSet(a, b []string) bool {
	a, b = slices.Clone(a), slices.Clone(b)
	slices.Sort(a)
	slices.Sort(b)
	return slices.Equal(a, b)
}

// PostAccess runs in the request transaction. Reuse the individual mutation
// checks, including delegation rules, for every recipient and permission.
func PostAccess(ctx context.Context, tx pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	id := b.S("role_id")
	// Reject an entire malformed batch instead of silently ignoring one list.
	for _, key := range []string{"add", "remove", "allow", "deny", "expected_assignments", "expected_permissions"} {
		var values []string
		if raw, ok := b[key]; ok && (json.Unmarshal(raw, &values) != nil || values == nil || slices.Contains(values, "")) {
			return nil, httpx.Bad("Invalid access change list.")
		}
	}
	add, remove, allow, deny := b.A("add"), b.A("remove"), b.A("allow"), b.A("deny")
	if id == "" || s.Hotel == "" || b.S("hotel_id") != s.Hotel || !access.Has(s, "roles.view") {
		return nil, httpx.Denied()
	}
	if (len(add) > 0 && !access.Has(s, "roles.assign")) || (len(remove) > 0 && !access.Has(s, "roles.revoke")) ||
		(len(allow)+len(deny) > 0 && !access.Has(s, "roles.update")) {
		return nil, httpx.Denied()
	}
	if len(add)+len(remove)+len(allow)+len(deny) == 0 {
		return nil, httpx.Bad("Choose a change first.")
	}
	role, err := lockRole(ctx, tx, s.Tenant, id)
	if err != nil {
		return nil, err
	}
	if role.system {
		return nil, httpx.Denied()
	}
	current, err := rolePermissionCodes(ctx, tx, s.Tenant, id)
	if err != nil {
		return nil, err
	}
	stale := httpx.Conflict("Role access changed. Refresh and review the latest assignments.")
	if !sameSet(current, b.A("expected_permissions")) {
		return nil, stale
	}
	var title string
	var active bool
	err = tx.QueryRow(ctx, `SELECT r.title,h.active FROM roles r JOIN hotels h ON h.tenant_id=r.tenant_id
 WHERE r.tenant_id=$1 AND r.id=$2 AND h.id=$3 FOR SHARE OF h`, s.Tenant, id, s.Hotel).Scan(&title, &active)
	if err != nil {
		return nil, err
	}
	if !active || b.S("title") != title {
		return nil, stale
	}
	rows, err := tx.Query(ctx, `SELECT id::text,user_id::text,coalesce(hotel_id::text,'') FROM assignments
 WHERE tenant_id=$1 AND role_id=$2`, s.Tenant, id)
	if err != nil {
		return nil, err
	}
	assigned := map[string]bool{}
	local := map[string]string{}
	var ids []string
	shared := false
	for rows.Next() {
		var key, user, hotel string
		if err = rows.Scan(&key, &user, &hotel); err != nil {
			rows.Close()
			return nil, err
		}
		if hotel == s.Hotel {
			local[key] = user
			ids = append(ids, key)
		} else {
			shared = true
		}
		if hotel == "" || hotel == s.Hotel {
			assigned[user] = true
		}
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if !sameSet(ids, b.A("expected_assignments")) {
		return nil, stale
	}
	next := slices.Clone(current)
	for _, code := range deny {
		i := slices.Index(next, code)
		if i < 0 || !slices.Contains(pageCodes, code) {
			return nil, httpx.Bad("Invalid page removal.")
		}
		next = slices.Delete(next, i, i+1)
	}
	for _, code := range allow {
		if !slices.Contains(pageCodes, code) || slices.Contains(current, code) || slices.Contains(next, code) {
			return nil, httpx.Bad("Invalid page selection.")
		}
		next = append(next, code)
	}
	if shared && len(allow)+len(deny) > 0 {
		return nil, httpx.Conflict("This role is shared. Its pages cannot be changed for just this hotel.")
	}
	var removed []string
	for _, key := range remove {
		user, ok := local[key]
		if !ok {
			return nil, stale
		}
		if _, err = PostRevoke(ctx, tx, s, "revoke", request.Input{"id": field(key)}); err != nil {
			return nil, err
		}
		removed = append(removed, user)
		delete(local, key)
	}
	if len(allow)+len(deny) > 0 {
		if _, err = PostRole(ctx, tx, s, "role", request.Input{"id": field(id), "title": field(title), "permissions": field(next)}); err != nil {
			return nil, err
		}
	}
	if len(add) > 0 {
		var eligible int
		err = tx.QueryRow(ctx, `SELECT count(*) FROM (
			SELECT m.user_id FROM memberships m JOIN users u ON u.id=m.user_id
			WHERE m.tenant_id=$1 AND m.user_id::text=ANY($2::text[]) AND m.active AND u.active
			ORDER BY m.user_id FOR SHARE OF m,u
		) eligible`, s.Tenant, add).Scan(&eligible)
		if err != nil {
			return nil, err
		}
		if eligible != len(add) {
			return nil, httpx.Bad("Choose distinct, active members of this company.")
		}
	}
	for _, user := range add {
		if assigned[user] {
			return nil, stale
		}
		if _, err = PostAssignment(ctx, tx, s, "assignment", request.Input{"role_id": field(id), "user_id": field(user), "hotel_id": field(s.Hotel)}); err != nil {
			return nil, err
		}
		assigned[user] = true
	}
	return map[string]any{"id": id, "ok": true, "before": map[string]any{"permissions": current, "removed_users": removed},
		"after": map[string]any{"permissions": next, "added_users": add, "role_id": id, "hotel_id": s.Hotel}}, nil
}
