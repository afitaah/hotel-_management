package guests

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func GetGuests(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	return database.List(c, x, sqlGetGuestsSelect, t)
}

func PostGuests(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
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

	var conflict string
	if e := x.QueryRow(c, sqlGuestDuplicate, t, id, idNumber, phone).Scan(&conflict); e != nil {
		return nil, e
	}
	if conflict == "id_number" {
		return nil, httpx.Conflict("Another guest already uses this ID document number.")
	}
	if conflict == "phone" && !b.B("confirm_duplicate") {
		return nil, httpx.Conflict("A guest with this mobile number already exists. Save again to confirm.")
	}

	if id != "" {
		v, e := database.Exec(c, x, sqlPostGuestsUpdate, t, id, name, phone, email, nationality, idType, idNumber)
		if e != nil {
			return nil, e
		}
		if m, ok := v.(map[string]bool); ok && m["ok"] {
			return map[string]any{"ok": true, "id": id, "name": name, "phone": phone, "email": email, "nationality": nationality, "id_type": idType, "id_number": idNumber}, nil
		}
		return v, nil
	}
	var guestID string
	e := x.QueryRow(c, sqlPostGuestsInsert, t, name, phone, email, nationality, idType, idNumber).Scan(&guestID)
	if e != nil {
		return nil, e
	}
	return map[string]any{"ok": true, "id": guestID, "name": name, "phone": phone, "email": email, "nationality": nationality, "id_type": idType, "id_number": idNumber}, nil
}
