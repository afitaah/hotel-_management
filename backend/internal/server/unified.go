package server

import (
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Unified keeps legacy Ethiopia URLs and mounts a second complete handler at /so.
// Each handler owns its authentication, pool and country-specific application state.
func Unified(et, so http.Handler, pools ...*pgxpool.Pool) http.Handler {
	secondary := http.StripPrefix("/so", so)
	ready := health(pools...)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/api/health" && r.Method == http.MethodGet:
			w.Header().Set("Cache-Control", "no-store")
			ready(w, r)
		case r.URL.Path == "/so":
			target := "/so/"
			if r.URL.RawQuery != "" {
				target += "?" + r.URL.RawQuery
			}
			http.Redirect(w, r, target, http.StatusPermanentRedirect)
		case strings.HasPrefix(r.URL.Path, "/so/"):
			secondary.ServeHTTP(w, r)
		default:
			et.ServeHTTP(w, r)
		}
	})
}
