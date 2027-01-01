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

func TestUnifiedWeb(t *testing.T) {
	site := func(country string) http.Handler {
		h, err := WithWeb(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write([]byte(country + r.URL.RequestURI())) }), fstest.MapFS{"index.html": {Data: []byte(country)}, "assets/app-abc.js": {Data: []byte("bundle")}})
		if err != nil {
			t.Fatal(err)
		}
		return h
	}
	h := Unified(site("ET"), site("SO"))
	for path, want := range map[string]string{"/expenses": "ET", "/so/expenses": "SO", "/so/api/hms/list?q=1": "SO/api/hms/list?q=1", "/api/login": "ET/api/login", "/something": "ET", "/assets/app-abc.js": "bundle"} {
		out := httptest.NewRecorder()
		h.ServeHTTP(out, httptest.NewRequest("GET", path, nil))
		if out.Code != 200 || out.Body.String() != want {
			t.Errorf("%s: %d %s", path, out.Code, out.Body.String())
		}
		if want == "bundle" && out.Header().Get("Cache-Control") != "public, max-age=31536000, immutable" {
			t.Error("asset cache missing")
		}
		if (want == "ET" || want == "SO") && out.Header().Get("Cache-Control") != "no-cache" {
			t.Error("stale index")
		}
	}
	out := httptest.NewRecorder()
	h.ServeHTTP(out, httptest.NewRequest("GET", "/so?a=1", nil))
	if out.Code != 308 || out.Header().Get("Location") != "/so/?a=1" {
		t.Error("incorrect mount redirect")
	}
}
