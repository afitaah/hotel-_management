package auth

import (
	"errors"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/access"

	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func (a *Service) Login(w http.ResponseWriter, r *http.Request) {
	b, e := request.Body(w, r)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	var u access.Identity
	e = a.DB.QueryRow(r.Context(), sqlLoginSelect, strings.ToLower(b.S("email")), b.S("password")).Scan(&u.ID, &u.Name, &u.Platform)
	if errors.Is(e, pgx.ErrNoRows) {
		httpx.Fail(w, httpx.Problem{Code: 401, Message: "Invalid email or password."})
		return
	}
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	t, e := token()
	if e == nil {
		_, e = a.DB.Exec(r.Context(), sqlLoginInsert, tokenHash(t), u.ID)
	}
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	httpx.Reply(w, 200, map[string]any{"token": t, "name": u.Name, "platform": u.Platform})
}
func (a *Service) Logout(w http.ResponseWriter, r *http.Request) {
	t := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	_, e := a.DB.Exec(r.Context(), sqlLogoutDelete, tokenHash(t))
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	httpx.Reply(w, 200, map[string]bool{"ok": true})
}
