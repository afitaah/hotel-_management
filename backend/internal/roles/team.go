package roles

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

type teamChange struct {
	Role        string   `json:"role_id"`
	Title       string   `json:"title"`
	Permissions []string `json:"permissions"`
	Remove      bool     `json:"remove"`
}

// PostTeamRoles edits one person's local roles in the request transaction.
// Inherited assignments participate in conflict detection but are never edited.
func PostTeamRoles(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	user, hotel := b.S("user_id"), b.S("hotel_id")
	var changes []teamChange
	var expected []string
	if user == "" || hotel == "" || json.Unmarshal(b["changes"], &changes) != nil || len(changes) == 0 ||
		json.Unmarshal(b["expected_assignments"], &expected) != nil || expected == nil {
		return nil, httpx.Bad("Select a member, hotel and roles to change.")
	}
	stale := httpx.Conflict("This account or role changed. Reload and review the latest access.")
	slices.SortFunc(changes, func(a, b teamChange) int { return strings.Compare(a.Role, b.Role) })
	for i, ch := range changes {
		if ch.Role == "" || ch.Permissions == nil || (i > 0 && changes[i-1].Role == ch.Role) {
			return nil, httpx.Bad("Choose each role once.")
		}
		code := "roles.assign"
		if ch.Remove {
			code = "roles.revoke"
		}
		if !access.Has(s, code) || !access.PermissionCoversHotel(s, code, hotel) {
			return nil, httpx.Denied()
		}
		meta, err := lockRole(c, x, s.Tenant, ch.Role)
		if err != nil {
			return nil, err
		}
		if meta.system {
			return nil, httpx.Denied()
		}
		perms, err := rolePermissionCodes(c, x, s.Tenant, ch.Role)
		if err != nil {
			return nil, err
		}
		var title string
		if err = x.QueryRow(c, "SELECT title FROM roles WHERE tenant_id=$1 AND id=$2", s.Tenant, ch.Role).Scan(&title); err != nil {
			return nil, err
		}
		if !sameSet(perms, ch.Permissions) || title != ch.Title {
			return nil, stale
		}
	}
	// Serialize edits even when two administrators change disjoint roles.
	var active bool
	err := x.QueryRow(c, `SELECT m.active AND u.active AND h.active FROM memberships m
 JOIN users u ON u.id=m.user_id JOIN hotels h ON h.tenant_id=m.tenant_id
 WHERE m.tenant_id=$1 AND m.user_id=$2 AND h.id=$3 FOR UPDATE OF m FOR SHARE OF u,h`, s.Tenant, user, hotel).Scan(&active)
	if errors.Is(err, pgx.ErrNoRows) || err == nil && !active {
		return nil, stale
	}
	if err != nil {
		return nil, err
	}
	rows, err := x.Query(c, `SELECT id::text,role_id::text,hotel_id IS NULL FROM assignments
 WHERE tenant_id=$1 AND user_id=$2 AND (hotel_id=$3 OR hotel_id IS NULL) ORDER BY id`, s.Tenant, user, hotel)
	if err != nil {
		return nil, err
	}
	local, wide := map[string]string{}, map[string]bool{}
	var ids []string
	for rows.Next() {
		var id, r string
		var inherited bool
		if err = rows.Scan(&id, &r, &inherited); err != nil {
			rows.Close()
			return nil, err
		}
		ids = append(ids, id)
		if inherited {
			wide[r] = true
		} else {
			local[r] = id
		}
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if !sameSet(ids, expected) {
		return nil, stale
	}
	added, removed := []string{}, []string{}
	for _, ch := range changes {
		if ch.Remove {
			id := local[ch.Role]
			if id == "" {
				return nil, stale
			}
			_, err = PostRevoke(c, x, s, "revoke", request.Input{"id": field(id)})
			removed = append(removed, ch.Title)
		} else {
			if local[ch.Role] != "" || wide[ch.Role] {
				return nil, stale
			}
			_, err = PostAssignment(c, x, s, "assignment", request.Input{"user_id": field(user), "hotel_id": field(hotel), "role_id": field(ch.Role)})
			added = append(added, ch.Title)
		}
		if err != nil {
			return nil, err
		}
	}
	if len(ids)+len(added) == len(removed) && !b.B("confirm_last") {
		return nil, httpx.Bad("Confirm removal of the last role at this hotel.")
	}
	return map[string]any{"ok": true, "id": user, "hotel_id": hotel, "before": map[string]any{"assignment_ids": ids},
		"after": map[string]any{"user_id": user, "hotel_id": hotel, "added": added, "removed": removed}}, nil
}
