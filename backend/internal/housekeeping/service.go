package housekeeping

import (
	"context"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/request"
)

func PostRoomReady(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	if e := database.LockHotel(c, x, t, h); e != nil {
		return nil, e
	}
	v, e := database.Exec(c, x, sqlPostRoomReadyUpdate, t, h, b.S("id"))
	if e != nil {
		return nil, e
	}
	_, e = x.Exec(c, sqlPostRoomReadyUpdate2, t, h, b.S("id"))
	return v, e
}

func GetHousekeeping(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	return database.List(c, x, sqlGetHousekeepingSelect, t, h)
}

func PostHousekeeping(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	if e := database.LockHotel(c, x, t, h); e != nil {
		return nil, e
	}
	var room string
	status := b.S("status")
	e := x.QueryRow(c, sqlPostHousekeepingUpdate, t, h, b.S("id"), status).Scan(&room)
	if e != nil {
		return nil, e
	}
	if status == "DONE" {
		return database.Exec(c, x, sqlPostHousekeepingUpdate2, t, h, room)
	}
	return map[string]bool{"ok": true}, nil
}
