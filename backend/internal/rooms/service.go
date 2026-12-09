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
