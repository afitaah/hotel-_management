package auth

import (
	"testing"
	"time"
)

func TestTOTPRoundTrip(t *testing.T) {
	secret, err := newTOTPSecret()
	if err != nil {
		t.Fatal(err)
	}
	now := time.Unix(1_700_000_000, 0).UTC()
	code, err := totpCode(secret, now)
	if err != nil {
		t.Fatal(err)
	}
	if !verifyTOTP(secret, code, now) {
		t.Fatalf("expected code %s to verify", code)
	}
	if verifyTOTP(secret, "000000", now) {
		t.Fatal("unexpected verify for wrong code")
	}
}

func TestOtpauthURL(t *testing.T) {
	u := otpauthURL("owner@demo.local", "ABC123")
	if u == "" || u[:10] != "otpauth://" {
		t.Fatalf("unexpected url %q", u)
	}
}
