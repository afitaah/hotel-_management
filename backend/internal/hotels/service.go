package hotels

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func PostHotel(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	if b.S("id") != "" && b.N("tax_rate") != "" {
		return database.Exec(c, x, sqlPostHotelTax, t, b.S("id"), b.N("tax_rate"))
	}
	if b.S("name") == "" || b.S("code") == "" {
		return nil, httpx.Bad("Hotel name and code required.")
	}
	return database.Exec(c, x, sqlPostHotelInsert, t, strings.ToUpper(b.S("code")), b.S("name"))
}
