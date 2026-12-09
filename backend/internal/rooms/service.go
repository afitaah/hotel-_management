package rooms

import (
	"context"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func GetRooms(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	return database.List(c, x, sqlGetRoomsSelect, t, h)
}

func GetRoomTypes(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	return database.List(c, x, sqlGetRoomTypesSelect, t, h)
}

func PostRoomTypes(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	if b.S("name") == "" {
		return nil, httpx.Bad("Name is required.")
	}
	return database.Exec(c, x, sqlPostRoomTypesInsert, t, h, b.S("name"), b.N("rate"), b.N("capacity"))
}

func PostRooms(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	if b.S("number") == "" {
		return nil, httpx.Bad("Room number is required.")
	}
	return database.Exec(c, x, sqlPostRoomsInsert, t, h, b.S("type_id"), b.S("number"), b.S("floor"))
}

func GetRates(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	return database.List(c, x, sqlGetRatesSelect, s.Tenant, s.Hotel)
}

func GetAvailableRooms(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	arrival := b.S("arrival")
	departure := b.S("departure")
	if arrival == "" || departure == "" {
		return nil, httpx.Bad("Arrival and departure dates are required.")
	}
	var valid bool
	if e := x.QueryRow(c, `SELECT $1::date < $2::date`, arrival, departure).Scan(&valid); e != nil || !valid {
		return nil, httpx.Bad("Departure must be after arrival.")
	}
	return database.List(c, x, sqlGetAvailableRoomsSelect, s.Tenant, s.Hotel, arrival, departure)
}

func PostRates(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	if b.S("type_id") == "" || b.S("stay_date") == "" {
		return nil, httpx.Bad("Room type and stay date are required.")
	}
	return database.Exec(c, x, sqlPostRatesUpsert, t, h, b.S("type_id"), b.S("stay_date"), b.N("rate"))
}
