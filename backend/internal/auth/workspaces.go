package auth

import (
	"encoding/json"

	"net/http"

	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
)

func (a *Service) Workspaces(w http.ResponseWriter, r *http.Request) {
	u, e := a.Identity(r)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	ctx := r.Context()
	rows, e := a.DB.Query(ctx, sqlWorkspacesSelect, u.ID)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	type T struct{ ID, Name string }
	ts := []T{}
	for rows.Next() {
		var t T
		if e = rows.Scan(&t.ID, &t.Name); e != nil {
			break
		}
		ts = append(ts, t)
	}
	if e == nil {
		e = rows.Err()
	}
	rows.Close()
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	out := []any{}
	for _, t := range ts {
		tx, e := a.DB.Begin(ctx)
		if e != nil {
			httpx.Fail(w, e)
			return
		}
		e = database.SetTenant(ctx, tx, t.ID)
		var hs json.RawMessage
		if e == nil {
			hs, e = database.List(ctx, tx, sqlWorkspacesSelect2, t.ID, u.ID)
		}
		_ = tx.Rollback(ctx)
		if e != nil {
			httpx.Fail(w, e)
			return
		}
		out = append(out, map[string]any{"id": t.ID, "name": t.Name, "hotels": hs})
	}
	httpx.Reply(w, 200, map[string]any{"name": u.Name, "platform": u.Platform, "tenants": out})
}
