package request

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestWithID(t *testing.T) {
	handler := WithID(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if id := ID(r.Context()); len(id) != 32 || id != w.Header().Get(IDHeader) {
			t.Fatalf("invalid request ID %q", id)
		}
	}))
	r := httptest.NewRequest(http.MethodGet, "/", nil)
	r.Header.Set(IDHeader, "caller supplied")
	first, second := httptest.NewRecorder(), httptest.NewRecorder()
	handler.ServeHTTP(first, r)
	handler.ServeHTTP(second, r)
	if first.Header().Get(IDHeader) == second.Header().Get(IDHeader) {
		t.Fatal("each request must receive a distinct generated ID")
	}
}
