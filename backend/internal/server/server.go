package server

import (
	"net/http"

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
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		if e := a.DB.Ping(r.Context()); e != nil {
			httpx.Reply(w, 503, map[string]string{"status": "unavailable"})
			return
		}
		httpx.Reply(w, 200, map[string]string{"status": "ok"})
	})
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
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		mux.ServeHTTP(w, r)
	})

	return request.WithID(handler)
}
