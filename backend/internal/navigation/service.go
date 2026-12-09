package navigation

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/request"
)

func GetContext(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	nav, e := database.List(c, x, sqlGetContextSelect, t)
	if e != nil {
		return nil, e
	}
	var ms []map[string]any
	_ = json.Unmarshal(nav, &ms)
	allowed := map[string]bool{}
	for _, m := range ms {
		p, _ := m["permission_code"].(string)
		if m["visible"] == true && (p == "" || s.Perm[p]) {
			allowed[m["code"].(string)] = true
		}
	}
	filtered := []map[string]any{}
	for _, m := range ms {
		if !allowed[m["code"].(string)] {
			continue
		}
		parent, _ := m["parent_code"].(string)
		if parent != "" && !allowed[parent] {
			continue
		}
		filtered = append(filtered, m)
	}
	info, e := database.Object(c, x, sqlGetContextSelect2, t, h)
	return map[string]any{"menus": filtered, "permissions": s.Perm, "info": info}, e
}
