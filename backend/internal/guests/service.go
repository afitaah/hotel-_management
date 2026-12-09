package guests

import (
	"context"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func GetGuests(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	return database.List(c, x, sqlGetGuestsSelect, t)
}

func PostGuests(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	if b.S("name") == "" {
		return nil, httpx.Bad("Guest name required.")
	}
	return database.Exec(c, x, sqlPostGuestsInsert, t, b.S("name"), b.S("phone"), b.S("email"), b.S("nationality"))
}
