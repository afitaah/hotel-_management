package modules

import (
	"context"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/request"
)

func PostModule(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	return database.Exec(c, x, sqlPostModuleInsert, t, b.S("code"), b.B("enabled"))
}
