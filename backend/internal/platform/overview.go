package platform

import (
	"context"
	"encoding/json"
	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/config"
)

// Batch the tenant-local reads in a single round trip. Each query still runs
// under the same isolation policy as the business detail screen.
func overview(ctx context.Context, tx pgx.Tx, user string, deployment config.Deployment, legacy bool) (any, error) {
	caps, err := access.LoadPlatformCapabilities(ctx, tx, user)
	if err != nil {
		return nil, err
	}
	rows, err := tx.Query(ctx, "SELECT id::text FROM tenants WHERE country=$1 ORDER BY created_at DESC,id", deployment.Country)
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
		batch.Queue(sqlHandleSelect, id, caps[access.CapTenantsManage])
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
	if legacy {
		return items, nil
	}
	return map[string]any{"defaults": deployment, "businesses": items, "manage": caps[access.CapTenantsManage],
		"enter":    caps[access.CapTenantWorkspaceEnter] && (caps[access.CapTenantConfigManage] || caps[access.CapTenantOperationsManage] || caps[access.CapAccessDelegate] || caps[access.CapAuditView]),
		"delegate": caps[access.CapAccessDelegate], "audit": caps[access.CapAuditView]}, nil
}
