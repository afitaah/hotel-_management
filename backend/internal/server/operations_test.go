package server

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func TestEveryProtectedOperationDeniesMissingPermission(t *testing.T) {
	for key, ep := range endpoints {
		if ep.permission == "" && len(ep.anyOf) == 0 {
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

func TestMemberChangesRejectLegacyAdminWithoutGranularPermission(t *testing.T) {
	scope := access.Scope{Perm: map[string]bool{"admin.manage": true}}
	for _, body := range []string{
		`{"id":"member","name":"Updated name"}`,
		`{"id":"member","active":false}`,
		`{"id":"member","active":true}`,
	} {
		var input request.Input
		if err := json.Unmarshal([]byte(body), &input); err != nil {
			t.Fatal(err)
		}
		_, err := dispatch(context.Background(), nil, scope, "POST", "member", input)
		var p httpx.Problem
		if !errors.As(err, &p) || p.Code != 403 {
			t.Errorf("expected 403 for member change %s, got %v", body, err)
		}
	}
}

func TestRoleChangesRejectLegacyAdminWithoutGranularPermission(t *testing.T) {
	scope := access.Scope{Perm: map[string]bool{"admin.manage": true}}
	for _, body := range []string{
		`{"title":"Legacy admin role","permissions":["dashboard.view"]}`,
		`{"id":"role","title":"Legacy admin role","permissions":["dashboard.view"]}`,
	} {
		var input request.Input
		if err := json.Unmarshal([]byte(body), &input); err != nil {
			t.Fatal(err)
		}
		_, err := dispatch(context.Background(), nil, scope, "POST", "role", input)
		var p httpx.Problem
		if !errors.As(err, &p) || p.Code != 403 {
			t.Errorf("expected 403 for role change %s, got %v", body, err)
		}
	}
}

func TestPermissionRegistry(t *testing.T) {
	cases := []struct {
		key        string
		permission string
		anyOf      []string
	}{
		{key: "POST:payment", permission: "payments.collect"},
		{key: "POST:refund-credit", permission: "payments.refund"},
		{key: "GET:available-rooms", permission: "rooms.view"},
		{key: "POST:reverse", permission: "folios.reverse"},
		{key: "POST:role", anyOf: []string{"roles.create", "roles.update"}},
		{key: "POST:check-in", permission: "stays.check_in"},
		{key: "POST:night-audit", permission: "night_audit.close"},
		{key: "POST:rooms", anyOf: []string{"rooms.create", "rooms.update", "rooms.deactivate"}},
		{key: "POST:rates", anyOf: []string{"rates.update", "rates.create"}},
		{key: "POST:staff-member", permission: "staff.manage"},
		{key: "POST:staff-role", permission: "roles.create"},
		{key: "GET:settings", anyOf: []string{"staff.manage", "hotels.view", "members.view", "roles.view", "menus.view", "modules.view", "admin.manage"}},
		{key: "POST:hotel", anyOf: []string{"hotels.update", "hotels.deactivate", "admin.manage"}},
	}
	for _, c := range cases {
		ep := endpoints[c.key]
		if c.permission != "" && ep.permission != c.permission {
			t.Errorf("%s: wrong permission want %s got %s", c.key, c.permission, ep.permission)
		}
		if len(c.anyOf) > 0 {
			if len(ep.anyOf) != len(c.anyOf) {
				t.Errorf("%s: wrong anyOf %#v", c.key, ep.anyOf)
				continue
			}
			for i := range c.anyOf {
				if ep.anyOf[i] != c.anyOf[i] {
					t.Errorf("%s: wrong anyOf %#v", c.key, ep.anyOf)
					break
				}
			}
		}
	}
}

func TestPlatformOperationsRejectStoredMemberPermissions(t *testing.T) {
	for _, op := range []string{"role", "staff-role", "team-roles", "role-access", "assignment", "revoke", "user-access", "user-grant", "user-grant-revoke", "user-grant-reset", "user-delegation", "member", "menu", "module", "branch-module"} {
		method := "POST"
		if op == "user-access" {
			method = "GET"
		}
		ep := endpoints[method+":"+op]
		perms := map[string]bool{ep.permission: true, "admin.manage": true}
		for _, code := range ep.anyOf {
			perms[code] = true
		}
		for _, mode := range []string{access.ModeMember, access.ModePlatformManagement} {
			_, err := dispatch(context.Background(), nil, access.Scope{Mode: mode, Perm: perms}, method, op, nil)
			var problem httpx.Problem
			if !errors.As(err, &problem) || problem.Code != 403 {
				t.Errorf("%s without platform authority in %s mode got %v", op, mode, err)
			}
		}
	}
}
