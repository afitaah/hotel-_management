package settings

import (
	"context"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/request"
)

func GetSettings(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	queries := map[string]string{"modules": sqlGetSettingsSelect, "menus": sqlGetSettingsSelect2, "roles": sqlGetSettingsSelect3, "members": sqlGetSettingsSelect4, "assignments": sqlGetSettingsSelect5, "hotels": sqlGetSettingsSelect6}
	out := map[string]any{}
	for k, q := range queries {
		v, e := database.List(c, x, q, t)
		if e != nil {
			return nil, e
		}
		out[k] = v
	}
	v, e := database.List(c, x, sqlGetSettingsSelect7)
	out["permissions"] = v
	return out, e
}
