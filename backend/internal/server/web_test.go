package server

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"
)

func TestWeb(t *testing.T) {
	web := fstest.MapFS{"index.html": {Data: []byte("hotel")}, "assets/app.js": {Data: []byte("js")}}
	handler, err := WithWeb(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(204)
	}), web)
	if err != nil {
		t.Fatal(err)
	}
	for route, status := range map[string]int{"/": 200, "/night-audit": 200, "/assets/app.js": 200,
		"/api/health": 204, "/.env": 404, "/assets/": 404, "/missing.js": 404} {
		out := httptest.NewRecorder()
		handler.ServeHTTP(out, httptest.NewRequest("GET", route, nil))
		if out.Code != status || out.Header().Get("Content-Security-Policy") == "" {
			t.Errorf("%s returned %d", route, out.Code)
		}
	}
}
