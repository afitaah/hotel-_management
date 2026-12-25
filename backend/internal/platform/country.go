package platform

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

// Bind platform actions to the installation even when the user has full access.
func checkCountry(ctx context.Context, tx pgx.Tx, action string, b request.Input, country string) error {
	if requested := strings.ToUpper(b.S("country")); requested != "" && requested != country {
		return httpx.Denied()
	}
	var id string
	switch action {
	case "GET:activity", "POST:business-detail", "POST:status":
		id = b.S("id")
	case "POST:enter-workspace", "POST:entitle-module", "POST:branches":
		id = b.S("tenant_id")
	default:
		return nil
	}
	var allowed bool
	if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM tenants WHERE id::text=$1 AND country=$2)", id, country).Scan(&allowed); err != nil {
		return err
	}
	if !allowed {
		return httpx.Denied()
	}
	return nil
}
