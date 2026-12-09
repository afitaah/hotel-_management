package menus

import (
	"context"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func PostMenu(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	if b.S("title") == "" {
		return nil, httpx.Bad("Menu title required.")
	}
	if b.S("code") == "ADMIN" && !b.B("visible") {
		return nil, httpx.Bad("Administration navigation cannot be hidden.")
	}
	return database.Exec(c, x, sqlPostMenuInsert, t, b.S("code"), b.S("title"), b.N("sort_order"), b.B("visible"))
}
