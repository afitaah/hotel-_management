package reservations

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/billing"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/guests"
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
	rateOverride := b.N("nightly_rate")
	if rateOverride == "" {
		rateOverride = "0"
	}
	var overridePositive bool
	if e := x.QueryRow(c, `SELECT $1::numeric > 0`, rateOverride).Scan(&overridePositive); e != nil {
		return nil, httpx.Bad("Invalid rate override.")
	}
	if overridePositive {
		if e := access.Require(s, "reservations.rate_override"); e != nil {
			return nil, httpx.Denied()
		}
	} else {
		rateOverride = "0"
	}
	guestID := b.S("guest_id")
	if guestID == "" {
		return nil, httpx.Bad("Select a guest before confirming the reservation.")
	}
	available, err := guests.AvailableForReservation(c, x, s, guestID)
	if err != nil {
		return nil, err
	}
	if !available {
		return nil, httpx.Bad("Guest is unavailable at this property.")
	}
	roomID := b.S("room_id")
	arrival := b.S("arrival")
	departure := b.S("departure")
	var id, reference string
	e := x.QueryRow(c, sqlPostReservationsInsert, t, h, roomID, guestID, arrival, departure, rateOverride).Scan(&id, &reference)
	if errors.Is(e, pgx.ErrNoRows) {
		return nil, httpx.Conflict("Room is unavailable, its type is retired, or this hotel is inactive.")
	}
	if e != nil {
		return nil, e
	}
	if _, e = database.Exec(c, x, sqlPostReservationsInsert2, t, h, id); e != nil {
		return nil, e
	}
	if _, e = database.Exec(c, x, sqlPostReservationNightRates, t, h, id, rateOverride, roomID, arrival, departure); e != nil {
		return nil, e
	}
	return map[string]any{"ok": true, "id": id, "reference": reference}, nil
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
