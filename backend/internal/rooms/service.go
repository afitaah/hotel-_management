package rooms

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func GetRooms(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	return database.List(c, x, sqlGetRoomsSelect, s.Tenant, s.Hotel)
}

func GetRoomTypes(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	return database.List(c, x, sqlGetRoomTypesSelect, s.Tenant, s.Hotel)
}

func PostRoomTypes(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t, h := s.Tenant, s.Hotel
	id := b.S("id")
	if id != "" {
		if _, ok := b["active"]; ok {
			if !access.Has(s, "room_types.deactivate") {
				return nil, httpx.Denied()
			}
			if e := database.LockHotel(c, x, t, h); e != nil {
				return nil, e
			}
			active := b.B("active")
			if !active {
				var used bool
				if e := x.QueryRow(c, sqlRoomTypeHasActiveRooms, t, h, id).Scan(&used); e != nil {
					return nil, e
				}
				if used {
					return nil, httpx.Conflict("Retire or reassign active rooms before retiring this room type.")
				}
			}
			return database.Exec(c, x, sqlPostRoomTypesActive, t, h, id, active)
		}
		if !access.Has(s, "room_types.update") {
			return nil, httpx.Denied()
		}
		if e := database.LockHotel(c, x, t, h); e != nil {
			return nil, e
		}
		var rate any
		var capacity any
		if b.N("rate") != "" {
			rate = b.N("rate")
		}
		if b.N("capacity") != "" {
			capacity = b.N("capacity")
		}
		return database.Exec(c, x, sqlPostRoomTypesUpdate, t, h, id, b.S("name"), rate, capacity)
	}
	if !access.Has(s, "room_types.create") {
		return nil, httpx.Denied()
	}
	if b.S("name") == "" {
		return nil, httpx.Bad("Name is required.")
	}
	return database.Exec(c, x, sqlPostRoomTypesInsert, t, h, b.S("name"), b.N("rate"), b.N("capacity"))
}

func PostRooms(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t, h := s.Tenant, s.Hotel
	id := b.S("id")
	if id != "" {
		if _, ok := b["active"]; ok {
			if !access.Has(s, "rooms.deactivate") {
				return nil, httpx.Denied()
			}
			if e := database.LockHotel(c, x, t, h); e != nil {
				return nil, e
			}
			active := b.B("active")
			if !active {
				var stays, future bool
				if e := x.QueryRow(c, sqlRoomHasActiveStay, t, h, id).Scan(&stays); e != nil {
					return nil, e
				}
				if stays {
					return nil, httpx.Conflict("Cannot retire a room with a guest still checked in.")
				}
				if e := x.QueryRow(c, sqlRoomHasFutureBookings, t, h, id).Scan(&future); e != nil {
					return nil, e
				}
				if future {
					return nil, httpx.Conflict("Cannot retire a room with confirmed future bookings.")
				}
			} else {
				var typeOK bool
				if e := x.QueryRow(c, sqlRoomTypeActiveForRoom, t, h, id).Scan(&typeOK); e != nil {
					return nil, e
				}
				if !typeOK {
					return nil, httpx.Conflict("Cannot restore a room whose room type is retired. Restore the room type first.")
				}
			}
			return database.Exec(c, x, sqlPostRoomsActive, t, h, id, active)
		}
		if !access.Has(s, "rooms.update") {
			return nil, httpx.Denied()
		}
		if e := database.LockHotel(c, x, t, h); e != nil {
			return nil, e
		}
		var beforeNumber, beforeFloor, beforeTypeID, beforeTypeName string
		var beforeActive, beforeTypeActive bool
		e := x.QueryRow(c, sqlRoomBefore, t, h, id).Scan(
			&beforeNumber, &beforeFloor, &beforeActive, &beforeTypeID, &beforeTypeName, &beforeTypeActive,
		)
		if errors.Is(e, pgx.ErrNoRows) {
			return nil, httpx.Bad("Room was not found.")
		}
		if e != nil {
			return nil, e
		}
		typeID := b.S("type_id")
		if typeID != "" {
			var typeOK bool
			if e = x.QueryRow(c, sqlRoomTypeActive, t, h, typeID).Scan(&typeOK); e != nil {
				return nil, e
			}
			if !typeOK {
				return nil, httpx.Conflict("Cannot move a room onto a retired room type.")
			}
		}
		if _, e = database.Exec(c, x, sqlPostRoomsUpdate, t, h, id, typeID, b.S("number"), b.S("floor")); e != nil {
			return nil, e
		}
		afterNumber := b.S("number")
		if afterNumber == "" {
			afterNumber = beforeNumber
		}
		afterType := typeID
		if afterType == "" {
			afterType = beforeTypeID
		}
		return map[string]any{
			"ok": true,
			"id": id,
			"before": map[string]any{
				"number": beforeNumber, "floor": beforeFloor, "active": beforeActive,
				"type_id": beforeTypeID, "type": beforeTypeName,
			},
			"after": map[string]any{
				"number": afterNumber, "floor": b.S("floor"), "type_id": afterType,
			},
		}, nil
	}
	if !access.Has(s, "rooms.create") {
		return nil, httpx.Denied()
	}
	if b.S("number") == "" {
		return nil, httpx.Bad("Room number is required.")
	}
	if e := database.LockHotel(c, x, t, h); e != nil {
		return nil, e
	}
	typeID := b.S("type_id")
	if typeID != "" {
		var typeOK bool
		if e := x.QueryRow(c, sqlRoomTypeActive, t, h, typeID).Scan(&typeOK); e != nil {
			return nil, e
		}
		if !typeOK {
			return nil, httpx.Conflict("Cannot create a room on a retired room type.")
		}
	}
	return database.Exec(c, x, sqlPostRoomsInsert, t, h, typeID, b.S("number"), b.S("floor"))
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
