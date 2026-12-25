package subscriptions

import (
	"context"
	"testing"
)

func TestProductionBillingOffBeforeDatabaseAccess(t *testing.T) {
	t.Setenv("HMS_ENV", "production")
	for _, v := range []string{"", "false", "1", "yes"} {
		t.Setenv("HMS_BILLING_ENABLED", v)
		ready, err := Ready(context.Background(), nil)
		if ready || err != nil {
			t.Fatalf("unexpected production billing access for %q", v)
		}
	}
}
