package guests

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func GetGuests(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t, h := s.Tenant, s.Hotel
	if canViewBusinessGuests(s) {
		return database.List(c, x, sqlGetGuestsSelectWide, t, b.Offset())
	}
	return database.List(c, x, sqlGetGuestsSelectHotel, t, h, b.Offset())
}

func canViewBusinessGuests(s access.Scope) bool {
	return s.Mode != access.ModePlatformManagement &&
		(access.PermissionTenantWide(s, "guests.view") || access.PermissionTenantWide(s, "admin.manage"))
}

func AvailableForReservation(c context.Context, x pgx.Tx, s access.Scope, guestID string) (bool, error) {
	var available bool
	err := x.QueryRow(c, sqlGuestAvailableForReservation, s.Tenant, s.Hotel, guestID, canViewBusinessGuests(s)).Scan(&available)
	return available, err
}

func PostGuests(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t, h := s.Tenant, s.Hotel
	name := strings.TrimSpace(b.S("name"))
	if name == "" {
		return nil, httpx.Bad("Guest name required.")
	}
	phone := strings.TrimSpace(b.S("phone"))
	email := strings.TrimSpace(b.S("email"))
	nationality := strings.TrimSpace(b.S("nationality"))
	idType := strings.TrimSpace(b.S("id_type"))
	idNumber := strings.TrimSpace(b.S("id_number"))
	id := b.S("id")

	var homeHotel, beforeName, beforePhone, beforeEmail, beforeNationality, beforeIDType, beforeIDNumber string
	if id != "" {
		e := x.QueryRow(c, sqlGuestHomeHotel, t, id).Scan(
			&homeHotel, &beforeName, &beforePhone, &beforeEmail, &beforeNationality, &beforeIDType, &beforeIDNumber,
		)
		if errors.Is(e, pgx.ErrNoRows) {
			return nil, httpx.Bad("Guest was not found.")
		}
		if e != nil {
			return nil, e
		}
		if s.Mode == access.ModePlatformManagement && homeHotel != h {
			return nil, httpx.Denied()
		}
		// Legacy guests with no home hotel require business-wide guests.create only.
		if homeHotel == "" {
			if !access.PermissionTenantWide(s, "guests.create") {
				return nil, httpx.Denied()
			}
		} else if !access.PermissionCoversHotel(s, "guests.create", homeHotel) && !access.PermissionCoversHotel(s, "admin.manage", homeHotel) {
			// Write authority is evaluated at the guest's home hotel, not the session hotel alone.
			return nil, httpx.Denied()
		}
	} else if !access.Has(s, "guests.create") && !access.Has(s, "admin.manage") {
		return nil, httpx.Denied()
	}

	if !strings.ContainsAny(phone, "0123456789") {
		return nil, httpx.Bad("Enter a mobile number for this guest.")
	}

	// Duplicate detection may scan business-wide when the actor can view widely.
	wideView := canViewBusinessGuests(s)
	var conflict string
	if e := x.QueryRow(c, sqlGuestDuplicate, t, id, idNumber, phone, wideView, h).Scan(&conflict); e != nil {
		return nil, e
	}
	if conflict == "id_number" {
		return nil, httpx.Conflict("Another guest already uses this ID document number.")
	}
	if conflict == "phone" && !b.B("confirm_duplicate") {
		return nil, httpx.Conflict("A guest with this mobile number already exists. Save again to confirm.")
	}

	if id != "" {
		v, e := database.Exec(c, x, sqlPostGuestsUpdate, t, id, homeHotel, name, phone, email, nationality, idType, idNumber)
		if e != nil {
			return nil, e
		}
		if m, ok := v.(map[string]bool); ok && m["ok"] {
			changed := guestChangedFields(
				beforeName, beforePhone, beforeEmail, beforeNationality, beforeIDType, beforeIDNumber,
				name, phone, email, nationality, idType, idNumber,
			)
			return map[string]any{
				"ok": true, "id": id, "hotel_id": homeHotel,
				"name": name, "phone": phone, "email": email, "nationality": nationality,
				"id_type": idType, "id_number": idNumber,
				"changed": changed,
				"before":  guestAuditSnapshot(homeHotel, beforeName, beforePhone, beforeEmail, beforeNationality, beforeIDType, beforeIDNumber),
				"after":   guestAuditSnapshot(homeHotel, name, phone, email, nationality, idType, idNumber),
			}, nil
		}
		return v, nil
	}
	var guestID string
	e := x.QueryRow(c, sqlPostGuestsInsert, t, h, name, phone, email, nationality, idType, idNumber).Scan(&guestID)
	if e != nil {
		return nil, e
	}
	return map[string]any{
		"ok": true, "id": guestID, "hotel_id": h,
		"name": name, "phone": phone, "email": email, "nationality": nationality,
		"id_type": idType, "id_number": idNumber,
		"changed": guestCreatedFields(name, phone, email, nationality, idType, idNumber),
		"after":   guestAuditSnapshot(h, name, phone, email, nationality, idType, idNumber),
	}, nil
}
