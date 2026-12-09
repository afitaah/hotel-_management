package platform

import (
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"

	"hms.local/backend/internal/auth"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

type Service struct {
	DB   *pgxpool.Pool
	Auth *auth.Service
}

func (a *Service) Handle(w http.ResponseWriter, r *http.Request) {
	u, e := a.Auth.Identity(r)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	if !u.Platform {
		httpx.Fail(w, httpx.Denied())
		return
	}
	b, e := request.Body(w, r)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	c := r.Context()
	x, e := a.DB.Begin(c)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	defer x.Rollback(c)
	var v any
	switch r.Method + ":" + r.PathValue("op") {
	case "GET:tenants":
		v, e = database.List(c, x, sqlHandleSelect)
	case "POST:tenants":
		if e = auth.ValidateUser(b); e != nil {
			break
		}
		if b.S("tenant_name") == "" || b.S("code") == "" || b.S("hotel_name") == "" {
			e = httpx.Bad("Tenant name, code and first hotel name required.")
			break
		}
		var t, id, role string
		code := strings.ToUpper(b.S("code"))
		smoke := strings.HasPrefix(code, "SMOKE_")
		e = x.QueryRow(c, sqlHandleInsert, code, b.S("tenant_name"), smoke).Scan(&t)
		if e != nil {
			break
		}
		if e = database.SetTenant(c, x, t); e != nil {
			break
		}
		e = x.QueryRow(c, sqlHandleInsert2, strings.ToLower(b.S("email")), b.S("name"), b.S("password")).Scan(&id)
		if e != nil {
			break
		}
		_, e = x.Exec(c, sqlHandleInsert3, t, id)
		if e != nil {
			break
		}
		_, e = x.Exec(c, sqlHandleInsert4, t, b.S("hotel_name"))
		if e != nil {
			break
		}
		_, e = x.Exec(c, sqlHandleInsert5, t)
		if e != nil {
			break
		}
		e = x.QueryRow(c, sqlHandleInsert6, t).Scan(&role)
		if e != nil {
			break
		}
		_, e = x.Exec(c, sqlHandleInsert7, t, role)
		if e != nil {
			break
		}
		v, e = database.Exec(c, x, sqlHandleInsert8, t, id, role)
		if e == nil {
			_, e = x.Exec(c, sqlHandleInsert9, t, u.ID)
		}
	case "POST:status":
		v, e = database.Exec(c, x, sqlHandleUpdate, b.S("id"), b.B("active"))
		if e == nil {
			e = database.SetTenant(c, x, b.S("id"))
		}
		if e == nil {
			_, e = x.Exec(c, sqlHandleInsert10, b.S("id"), u.ID)
		}
	case "POST:purge-smoke":
		v, e = database.Exec(c, x, sqlHandlePurgeSmoke)
	default:
		e = httpx.Problem{Code: 404, Message: "Unknown platform operation."}
	}
	if e == nil {
		e = x.Commit(c)
	}
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	httpx.Reply(w, 200, v)
}
