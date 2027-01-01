package dashboard

import (
	"context"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/request"
)

func GetDashboard(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	return database.Object(c, x, sqlGetDashboardSelect, t, h, s.Perm["folios.view"], s.Perm["expenses.view"])
}
