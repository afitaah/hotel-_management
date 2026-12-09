package access

import "testing"

func TestRequire(t *testing.T) {
	s := Scope{Perm: map[string]bool{"rooms.view": true}}
	if Require(s, "rooms.view") != nil {
		t.Fatal("expected access")
	}
	if Require(s, "rooms.manage") == nil {
		t.Fatal("write must be denied")
	}
	if Require(Scope{}, "rooms.view") == nil {
		t.Fatal("empty scope must be denied")
	}
}
