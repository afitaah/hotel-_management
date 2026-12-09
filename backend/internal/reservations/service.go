package reservations

import (
	"context"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/billing"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func GetReservations(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	return database.List(c, x, sqlGetReservationsSelect, t, h)
}

func PostReservations(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	if e := database.LockHotel(c, x, t, h); e != nil {
		return nil, e
	}
	var id string
	e := x.QueryRow(c, sqlPostReservationsInsert, t, h, b.S("room_id"), b.S("guest_id"), b.S("arrival"), b.S("departure")).Scan(&id)
	if e != nil {
		return nil, e
	}
	return database.Exec(c, x, sqlPostReservationsInsert2, t, h, id)
}

func PostCancel(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	if e := database.LockHotel(c, x, t, h); e != nil {
		return nil, e
	}
	status := "CANCELLED"
	if op == "no-show" {
		status = "NO_SHOW"
	}
	v, e := database.Exec(c, x, sqlPostCancelUpdate, t, h, b.S("id"), status)
	if e != nil {
		return nil, e
	}
	_, e = x.Exec(c, sqlPostCancelUpdate2, t, h, b.S("id"))
	return v, e
}

func PostCheckIn(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	u := s.User.ID
	if e := database.LockHotel(c, x, t, h); e != nil {
		return nil, e
	}
	var id string
	e := x.QueryRow(c, sqlPostCheckInUpdate, t, h, b.S("id")).Scan(&id)
	if e != nil {
		return nil, e
	}
	return billing.PostNight(c, x, t, h, u, id)
}

func PostCheckOut(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	if e := database.LockHotel(c, x, t, h); e != nil {
		return nil, e
	}
	var settled bool
	var room string
	e := x.QueryRow(c, sqlPostCheckOutSelect, t, h, b.S("id")).Scan(&settled, &room)
	if e != nil {
		return nil, e
	}
	if !settled {
		return nil, httpx.Conflict("Settle the guest folio before checkout.")
	}
	_, e = x.Exec(c, sqlPostCheckOutUpdate, t, h, b.S("id"))
	if e != nil {
		return nil, e
	}
	_, e = x.Exec(c, sqlPostCheckOutUpdate2, t, h, b.S("id"))
	if e != nil {
		return nil, e
	}
	_, e = x.Exec(c, sqlPostCheckOutUpdate3, t, h, room)
	if e != nil {
		return nil, e
	}
	_, e = x.Exec(c, sqlPostCheckOutInsert, t, h, room)
	return map[string]bool{"ok": true}, e
}
