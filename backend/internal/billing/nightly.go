package billing

import (
	"context"

	"github.com/jackc/pgx/v5"
)

func PostNight(c context.Context, x pgx.Tx, t, h, u, id string) (any, error) {
	_, e := x.Exec(c, sqlPostNightInsert, t, h, u, id)
	return map[string]bool{"ok": true}, e
}
