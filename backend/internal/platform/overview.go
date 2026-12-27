package platform

import (
	"context"
	"encoding/json"
	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/config"
	"hms.local/backend/internal/subscriptions"
)

// Batch the tenant-local reads in a single round trip. Each query still runs
// under the same isolation policy as the business detail screen.
func overview(ctx context.Context, tx pgx.Tx, user string, deployment config.Deployment, legacy bool) (any, error) {
	caps, err := access.LoadPlatformCapabilities(ctx, tx, user)
	if err != nil {
		return nil, err
	}
	items, err := tenantSummaries(ctx, tx, deployment.Country, false, sqlHandleSelect, caps[access.CapTenantsManage])
	if err != nil {
		return nil, err
	}
	if legacy {
		return items, nil
	}
	ready, err := subscriptions.Ready(ctx, tx)
	if err != nil {
		return nil, err
	}
	return map[string]any{"defaults": deployment, "businesses": items, "manage": caps[access.CapTenantsManage],
		"sales":         caps[access.CapHotelSalesView],
		"subscriptions": ready && caps[access.CapSubscriptionsManage],
		"invoices":      ready && caps[subscriptions.ViewInvoices],
		"enter":         caps[access.CapTenantWorkspaceEnter] && (caps[access.CapTenantConfigManage] || caps[access.CapTenantOperationsManage] || caps[access.CapAccessDelegate] || caps[access.CapAuditView]),
		"configure":     caps[access.CapTenantConfigManage], "operate": caps[access.CapTenantOperationsManage], "delegate": caps[access.CapAccessDelegate], "audit": caps[access.CapAuditView]}, nil
}

func tenantSummaries(ctx context.Context, tx pgx.Tx, country string, excludeTests bool, query string, params ...any) ([]json.RawMessage, error) {
	rows, err := tx.Query(ctx, "SELECT id::text FROM tenants WHERE country=$1 AND (NOT $2::boolean OR NOT smoke_test) ORDER BY created_at DESC,id", country, excludeTests)
	if err != nil {
		return nil, err
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return nil, err
	}
	var batch pgx.Batch
	for _, id := range ids {
		batch.Queue("SELECT set_config('app.tenant_id',$1,true)", id)
		batch.Queue(query, append([]any{id}, params...)...)
	}
	items := make([]json.RawMessage, 0, len(ids))
	if len(ids) > 0 {
		results := tx.SendBatch(ctx, &batch)
		defer results.Close()
		for range ids {
			if _, err = results.Exec(); err != nil {
				return nil, err
			}
			var row []byte
			if err = results.QueryRow().Scan(&row); err != nil {
				return nil, err
			}
			items = append(items, row)
		}
		if err = results.Close(); err != nil {
			return nil, err
		}
	}
	return items, nil
}
