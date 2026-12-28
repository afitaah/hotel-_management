package server

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/jackc/pgx/v5"

	audredact "hms.local/backend/internal/audit"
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

func responseMap(v any, key string) map[string]any {
	m, ok := v.(map[string]any)
	if !ok {
		return nil
	}
	raw, ok := m[key]
	if !ok || raw == nil {
		return nil
	}
	switch typed := raw.(type) {
	case map[string]any:
		return typed
	case json.RawMessage:
		var snapshot map[string]any
		if json.Unmarshal(typed, &snapshot) == nil {
			return snapshot
		}
		return nil
	case string:
		if strings.TrimSpace(typed) == "" {
			return nil
		}
		return map[string]any{"name": typed}
	default:
		return map[string]any{"value": typed}
	}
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

// auditSubjectHotel prefers the hotel actually mutated over the workspace selection.
func auditSubjectHotel(sessionHotel, op string, v any) string {
	switch op {
	case "hotel":
		return responseString(v, "id")
	case "staff-member", "team-roles", "assignment", "revoke", "user-grant", "user-grant-revoke", "user-grant-reset", "user-delegation":
		return responseString(v, "hotel_id")
	case "guests":
		return responseString(v, "hotel_id")
	}
	return sessionHotel
}

func auditReason(op string, b request.Input, v any) string {
	if reason := responseString(v, "reason"); reason != "" {
		return reason
	}
	if after := responseMap(v, "after"); after != nil {
		if reason, ok := after["reason"].(string); ok && reason != "" {
			return reason
		}
	}
	switch op {
	case "reverse", "refund-credit":
		return b.S("description")
	}
	return b.S("reason")
}

func auditDetail(hotel, mode, op string, b request.Input, v any) map[string]any {
	detail := map[string]any{
		"hotel_id": hotel,
		"mode":     mode,
		"op":       op,
	}
	if before := responseMap(v, "before"); before != nil {
		detail["before"] = before
	}
	after := responseMap(v, "after")
	if after == nil {
		after = map[string]any{}
		keys := []string{"id", "name", "code", "title", "active", "number", "tax_rate", "enabled", "visible", "permission_code", "role_id", "user_id", "hotel_id", "type_id", "floor"}
		if op == "guests" {
			// Prefer handler-provided snapshots; never copy raw guest PII from the request body.
			keys = []string{"id", "name", "nationality", "id_type", "hotel_id"}
		}
		switch op {
		case "rates", "rates-retire", "rates-import-preview", "rates-import-commit":
			keys = nil
		}
		for _, key := range keys {
			if val, ok := b[key]; ok {
				after[key] = val
			}
		}
	}
	if len(after) > 0 {
		detail["after"] = after
	}
	if m, ok := v.(map[string]any); ok {
		if changed, ok := m["changed"]; ok {
			detail["changed"] = changed
		}
		switch op {
		case "rates", "rates-retire", "rates-import-preview", "rates-import-commit":
			for _, key := range []string{"type_id", "type_name", "stay_date", "effective_from", "effective_to", "old_rate", "rate", "reason", "batch_id", "filename", "content_hash", "summary", "applied"} {
				if value, ok := m[key]; ok {
					detail[key] = value
				}
			}
		}
	}
	if op == "guests" {
		if redacted, ok := audredact.RedactDetail(detail).(map[string]any); ok {
			return redacted
		}
	}
	return detail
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
	case "stay-type", "extend-stay", "check-in", "check-out", "cancel", "no-show":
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
		if n := responseString(v, "number"); n != "" {
			return "Room " + n
		}
		if before := responseMap(v, "before"); before != nil {
			if n, ok := before["number"].(string); ok && n != "" {
				return "Room " + n
			}
		}
	case "room-types":
		if name := b.S("name"); name != "" {
			return name
		}
	case "rates", "rates-retire":
		date := responseString(v, "stay_date")
		if date == "" {
			date = responseString(v, "effective_from")
		}
		return responseString(v, "type_name") + " · " + date
	case "rates-import-preview", "rates-import-commit":
		if name := responseString(v, "filename"); name != "" {
			return name
		}
		return "Tariff import"
	case "night-audit", "close-empty-days":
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
