package platform

import (
	"context"

	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/config"
)

// Standalone installations use environment defaults. Managed installations
// can only read their own view, never the registry or another site's settings.
func (a *Service) defaults(ctx context.Context, tx pgx.Tx) (config.Deployment, error) {
	d := a.Deployment
	var managed bool
	err := tx.QueryRow(ctx, "SELECT to_regclass(format('%I.installation_defaults', current_schema())) IS NOT NULL").Scan(&managed)
	if err != nil || !managed {
		return d, err
	}
	err = tx.QueryRow(ctx, "SELECT currency,timezone,revision FROM installation_defaults WHERE country=$1", d.Country).Scan(&d.Currency, &d.Zone, &d.Revision)
	return d, err
}
