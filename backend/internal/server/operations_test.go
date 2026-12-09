package server

import (
	"context"
	"errors"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/httpx"
	"testing"
)

func TestEveryProtectedOperationDeniesMissingPermission(t *testing.T) {
	for key, ep := range endpoints {
		if ep.permission == "" {
			if key != "GET:context" {
				t.Fatalf("unprotected operation %s", key)
			}
			continue
		}
		t.Run(key, func(t *testing.T) {
			for i := range key {
				if key[i] == ':' {
					_, err := dispatch(context.Background(), nil, access.Scope{Perm: map[string]bool{}}, key[:i], key[i+1:], nil)
					var p httpx.Problem
					if !errors.As(err, &p) || p.Code != 403 {
						t.Fatalf("want 403, got %v", err)
					}
					break
				}
			}
		})
	}
}
func TestUnknownOperation(t *testing.T) {
	_, err := dispatch(context.Background(), nil, access.Scope{}, "GET", "unknown", nil)
	var p httpx.Problem
	if !errors.As(err, &p) || p.Code != 404 {
		t.Fatalf("want 404, got %v", err)
	}
}
func TestPermissionRegistry(t *testing.T) {
	for _, c := range []struct{ key, permission string }{{"POST:payment", "payments.collect"}, {"POST:refund-credit", "payments.collect"}, {"GET:available-rooms", "rooms.view"}, {"POST:reverse", "folios.reverse"}, {"POST:role", "admin.manage"}, {"POST:check-in", "stays.check_in"}, {"POST:night-audit", "audit.close"}} {
		if endpoints[c.key].permission != c.permission {
			t.Errorf("%s: wrong permission", c.key)
		}
	}
}
