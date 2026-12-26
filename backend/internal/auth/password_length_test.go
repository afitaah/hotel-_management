package auth

import (
	"strings"
	"testing"
)

func TestPasswordLengthBoundary(t *testing.T) {
	for _, tc := range []struct {
		password string
		want     bool
	}{
		{"1234567", false},
		{"12345678", true},
		{strings.Repeat("\u00e9", 7), false},
		{strings.Repeat("\u00e9", 8), true},
		{strings.Repeat("a", 72), true},
		{strings.Repeat("a", 73), false},
		{strings.Repeat("\u00e9", 37), false},
	} {
		if validPasswordLength(tc.password) != tc.want {
			t.Errorf("unexpected validation for %d characters and %d bytes", len([]rune(tc.password)), len(tc.password))
		}
	}
}
