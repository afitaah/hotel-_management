package server

import (
	"context"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"hms.local/backend/internal/auth"
	"hms.local/backend/internal/config"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/platform"
	"hms.local/backend/internal/request"
)

type Server struct {
	DB       *pgxpool.Pool
	Auth     *auth.Service
	Platform *platform.Service
}

func New(db *pgxpool.Pool, deployment config.Deployment) *Server {
	a := &auth.Service{DB: db}
	return &Server{DB: db, Auth: a, Platform: &platform.Service{DB: db, Auth: a, Deployment: deployment}}
}
func (a *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/live", func(w http.ResponseWriter, r *http.Request) {
		httpx.Reply(w, 200, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("GET /api/health", health(a.DB))
	mux.HandleFunc("POST /api/login", a.Auth.Login)
	mux.HandleFunc("POST /api/login/mfa", a.Auth.LoginMfa)
	mux.HandleFunc("POST /api/logout", a.Auth.Logout)
	mux.HandleFunc("GET /api/workspaces", a.Auth.Workspaces)
	mux.HandleFunc("GET /api/auth/capabilities", a.Auth.AuthCapabilities)
	mux.HandleFunc("POST /api/password-reset/request", a.Auth.PasswordResetRequest)
	mux.HandleFunc("POST /api/password-reset/confirm", a.Auth.PasswordResetConfirm)
	mux.HandleFunc("GET /api/account", a.Auth.AccountProfile)
	mux.HandleFunc("POST /api/account/password", a.Auth.ChangePassword)
	mux.HandleFunc("POST /api/account/mfa", a.Auth.ConfigureMfa)
	mux.HandleFunc("GET /api/platform/{op}", a.Platform.Handle)
	mux.HandleFunc("POST /api/platform/{op}", a.Platform.Handle)
	mux.HandleFunc("GET /api/hms/{op}", a.tenant)
	mux.HandleFunc("POST /api/hms/{op}", a.tenant)
	return request.WithID(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		mux.ServeHTTP(w, r)
	}))
}

func health(pools ...*pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
		defer cancel()
		for _, db := range pools {
			var ready bool
			err := db.QueryRow(ctx, `SELECT EXISTS(SELECT FROM modules WHERE code='PMS')
			AND has_table_privilege(current_user,'reservations','SELECT')
			AND has_table_privilege(current_user,'folio_entries','INSERT')`).Scan(&ready)
			if err != nil || !ready {
				httpx.Reply(w, 503, map[string]string{"status": "unavailable"})
				return
			}
		}
		httpx.Reply(w, 200, map[string]string{"status": "ok"})
	}
}
