package server

import (
	"net/http"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func (a *Server) tenant(w http.ResponseWriter, r *http.Request) {
	u, e := a.Auth.Identity(r)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	b, e := request.Body(w, r)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	ctx := r.Context()
	tx, e := a.DB.Begin(ctx)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	defer tx.Rollback(ctx)
	s, e := access.Resolve(ctx, tx, u, r.Header.Get("X-Tenant"), r.Header.Get("X-Hotel"))
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	op := r.PathValue("op")
	v, e := dispatch(ctx, tx, s, r.Method, op, b)
	if e == nil && r.Method == "POST" {
		target := auditTarget(ctx, tx, s.Tenant, s.Hotel, op, b, v)
		_, e = tx.Exec(ctx, `INSERT INTO audit_logs(tenant_id,user_id,action,target) VALUES($1,$2,$3,$4)`, s.Tenant, u.ID, op, target)
	}
	if e == nil {
		e = tx.Commit(ctx)
	}
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	httpx.Reply(w, 200, v)
}
