package billing

import (
	"context"

	"github.com/jackc/pgx/v5"
)

func PostNight(c context.Context, x pgx.Tx, t, h, u, id string) (any, error) {
	_, e := x.Exec(c, sqlPostNightInsert, t, h, u, id, nil)
	return map[string]bool{"ok": true}, e
}

// PostArrival uses the reservation date returned by the locked check-in, never a client date.
func PostArrival(c context.Context, x pgx.Tx, t, h, u, id, arrival string) (any, error) {
	_, err := x.Exec(c, sqlPostNightInsert, t, h, u, id, arrival)
	return map[string]bool{"ok": true}, err
}
