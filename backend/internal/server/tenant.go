package server

import (
	"net/http"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/audit"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func (a *Server) tenant(w http.ResponseWriter, r *http.Request) {
	u, loginHash, e := a.Auth.IdentitySession(r)
	if e != nil {
		audit.LogDenied(r.Context(), e, audit.Event{Action: r.PathValue("op")})
		httpx.Fail(w, e)
		return
	}
	b, e := request.Body(w, r)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	ctx := r.Context()
	op := r.PathValue("op")
	if op == "owner-contact" || op == "owner-terms" || op == "owner-invoices" || op == "owner-dispute" {
		w.Header().Set("Cache-Control", "private, no-store")
	}
	event := audit.Event{Actor: u.ID, Action: op}
	tx, e := a.DB.Begin(ctx)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	defer tx.Rollback(ctx)
	s, e := access.ResolveRequest(
		ctx,
		tx,
		u,
		r.Header.Get("X-Tenant"),
		r.Header.Get("X-Hotel"),
		r.Header.Get("X-Management-Session"),
		loginHash,
	)
	if e != nil {
		audit.LogDenied(ctx, e, event)
		httpx.Fail(w, e)
		return
	}
	event.Tenant, event.Hotel, event.Mode = s.Tenant, s.Hotel, s.Mode
	s.LanguageHeader = r.Header.Get("Accept-Language")
	if s.Mode == access.ModePlatformManagement && !access.ManagementOperationAllowed(r.Method, op, s.ManagementCaps) {
		e = httpx.Problem{Code: 403, Message: "Operation is not allowed in management mode."}
		audit.LogDenied(ctx, e, event)
		httpx.Fail(w, e)
		return
	}
	if !s.HotelActive && r.Method == http.MethodPost {
		_, hasActive := b["active"]
		if !access.InactiveHotelRecoveryWrite(op, s.Hotel, b.S("id"), b.B("active"), hasActive) {
			e = httpx.Problem{Code: 403, Message: "Hotel is inactive. Reactivate it before making operational changes."}
			audit.LogDenied(ctx, e, event)
			httpx.Fail(w, e)
			return
		}
	}
	v, e := dispatch(ctx, tx, s, r.Method, op, b)
	result, _ := v.(map[string]any)
	idempotentRetry := (op == "rates-import-commit" || op == "extend-stay") && result["idempotent"] == true
	// The invoice ledger records owner disputes atomically. Keep private dispute
	// text and retry attempts out of the general staff activity feed.
	if e == nil && r.Method == "POST" && !idempotentRetry && op != "owner-dispute" && op != "owner-contact" {
		event.Hotel = auditSubjectHotel(s.Hotel, op, v)
		event.Target = auditTarget(ctx, tx, s.Tenant, event.Hotel, op, b, v)
		if s.Mode == access.ModePlatformManagement {
			event.Action = "mgmt:" + op
		}
		event.Detail = auditDetail(event.Hotel, s.Mode, op, b, v)
		if s.ManagementSessionID != "" {
			event.Detail["management_session_id"] = s.ManagementSessionID
		}
		event.Reason = auditReason(op, b, v)
		e = audit.Write(ctx, tx, event)
	}
	if e == nil {
		e = tx.Commit(ctx)
	}
	if e != nil {
		audit.LogDenied(ctx, e, event)
		httpx.Fail(w, e)
		return
	}
	httpx.Reply(w, 200, v)
}
