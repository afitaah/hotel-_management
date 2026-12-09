package server

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/request"
)

func responseString(v any, key string) string {
	switch m := v.(type) {
	case map[string]any:
		if s, ok := m[key].(string); ok {
			return strings.TrimSpace(s)
		}
	case map[string]string:
		return strings.TrimSpace(m[key])
	case json.RawMessage:
		var obj map[string]any
		if json.Unmarshal(m, &obj) == nil {
			if s, ok := obj[key].(string); ok {
				return strings.TrimSpace(s)
			}
		}
	}
	return ""
}

func lookupReservationRef(c context.Context, x pgx.Tx, tenant, hotel, id string) string {
	if id == "" {
		return ""
	}
	var ref string
	e := x.QueryRow(c, `SELECT reference FROM reservations WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3`, tenant, hotel, id).Scan(&ref)
	if e != nil {
		return ""
	}
	return ref
}

func lookupGuestName(c context.Context, x pgx.Tx, tenant, id string) string {
	if id == "" {
		return ""
	}
	var name string
	e := x.QueryRow(c, `SELECT name FROM guests WHERE tenant_id=$1 AND id=$2`, tenant, id).Scan(&name)
	if e != nil {
		return ""
	}
	return name
}

func lookupFolioRef(c context.Context, x pgx.Tx, tenant, hotel, folioID string) string {
	if folioID == "" {
		return ""
	}
	var ref string
	e := x.QueryRow(c, `SELECT b.reference FROM folios f JOIN reservations b ON b.id=f.reservation_id WHERE f.tenant_id=$1 AND f.hotel_id=$2 AND f.id=$3`, tenant, hotel, folioID).Scan(&ref)
	if e != nil {
		return ""
	}
	return ref
}

func lookupEntryRef(c context.Context, x pgx.Tx, tenant, hotel, entryID string) string {
	if entryID == "" {
		return ""
	}
	var ref string
	e := x.QueryRow(c, `SELECT coalesce(nullif(e.reference,''), b.reference)
FROM folio_entries e
JOIN folios f ON f.id=e.folio_id
JOIN reservations b ON b.id=f.reservation_id
WHERE e.tenant_id=$1 AND e.hotel_id=$2 AND e.id=$3`, tenant, hotel, entryID).Scan(&ref)
	if e != nil {
		return ""
	}
	return ref
}

// auditTarget prefers business references over raw request UUIDs.
func auditTarget(c context.Context, x pgx.Tx, tenant, hotel, op string, b request.Input, v any) string {
	if ref := responseString(v, "reference"); ref != "" {
		return ref
	}
	if name := responseString(v, "name"); name != "" && (op == "guests" || op == "rooms" || op == "room-types" || op == "member" || op == "hotel" || op == "role") {
		return name
	}
	if ref := b.S("reference"); ref != "" {
		return ref
	}
	switch op {
	case "reservations":
		if id := responseString(v, "id"); id != "" {
			if ref := lookupReservationRef(c, x, tenant, hotel, id); ref != "" {
				return ref
			}
		}
	case "check-in", "check-out", "cancel", "no-show":
		if ref := lookupReservationRef(c, x, tenant, hotel, b.S("id")); ref != "" {
			return ref
		}
	case "payment", "charge", "refund-credit":
		if ref := lookupFolioRef(c, x, tenant, hotel, b.S("id")); ref != "" {
			if b.S("reference") != "" {
				return ref + " · " + b.S("reference")
			}
			return ref
		}
	case "reverse":
		if ref := lookupEntryRef(c, x, tenant, hotel, b.S("id")); ref != "" {
			return ref
		}
	case "guests":
		if name := b.S("name"); name != "" {
			return name
		}
		if name := lookupGuestName(c, x, tenant, b.S("id")); name != "" {
			return name
		}
		if name := responseString(v, "name"); name != "" {
			return name
		}
	case "rooms":
		if n := b.S("number"); n != "" {
			return "Room " + n
		}
	case "room-types":
		if name := b.S("name"); name != "" {
			return name
		}
	case "rates":
		if d := b.S("stay_date"); d != "" {
			return d
		}
	case "night-audit":
		if d := b.S("date"); d != "" {
			return d
		}
	case "housekeeping", "room-ready":
		if id := b.S("id"); id != "" {
			return id
		}
	}
	if id := b.S("id"); id != "" {
		return id
	}
	if id := responseString(v, "id"); id != "" {
		return id
	}
	return ""
}
