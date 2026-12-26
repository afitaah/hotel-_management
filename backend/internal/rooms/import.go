package rooms

import (
	"context"
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

var lettersOnly = regexp.MustCompile("[^A-Z]")
var priceFormat = regexp.MustCompile(`^[0-9]{1,12}([.][0-9]{1,2})?$`)

func typePrefix(name string) string {
	key := strings.TrimSuffix(strings.ToUpper(strings.TrimSpace(name)), " ROOM")
	if prefix := map[string]string{"SINGLE": "SGL", "DOUBLE": "DBL", "DELUXE": "DLX", "TWIN": "TWN", "SUITE": "STE", "FAMILY": "FAM", "STANDARD": "STD"}[key]; prefix != "" {
		return prefix
	}
	letters := lettersOnly.ReplaceAllString(strings.ToUpper(name), "")
	if letters == "" {
		return "RMT"
	}
	return (letters + "XX")[:3]
}

// Call under the hotel's row lock. Include retired types so codes never change hands.
func nextCode(name string, used map[string]bool, highest int) (string, int) {
	prefix := typePrefix(name)
	start := highest + 1
	if start > 999 {
		start = 1
	}
	for n := start; n <= 999; n++ {
		code := fmt.Sprintf("%s%03d", prefix, n)
		if !used[code] {
			used[code] = true
			if n > highest {
				highest = n
			}
			return code, highest
		}
	}
	return "", highest
}

func importRows(b request.Input) ([]request.Input, error) {
	var rows []request.Input
	if json.Unmarshal(b["rows"], &rows) != nil || len(rows) < 1 || len(rows) > 100 || len(b) != 1 {
		return nil, httpx.Bad("Send 1 to 100 rows in one list.")
	}
	return rows, nil
}

func createTypes(c context.Context, x pgx.Tx, s access.Scope, batch []request.Input) (any, error) {
	if !access.Has(s, "room_types.create") {
		return nil, httpx.Denied()
	}
	if err := database.LockHotel(c, x, s.Tenant, s.Hotel); err != nil {
		return nil, err
	}
	records, err := x.Query(c, `SELECT name,COALESCE(type_code,'') FROM room_types WHERE tenant_id=$1 AND hotel_id=$2`, s.Tenant, s.Hotel)
	if err != nil {
		return nil, err
	}
	defer records.Close()
	names, used := map[string]bool{}, map[string]bool{}
	highest := 0
	for records.Next() {
		var name, code string
		if err := records.Scan(&name, &code); err != nil {
			return nil, err
		}
		names[strings.ToLower(strings.TrimSpace(name))] = true
		if len(code) == 6 {
			used[code] = true
			n, _ := strconv.Atoi(code[3:])
			if n > highest {
				highest = n
			}
		}
	}
	if err := records.Err(); err != nil {
		return nil, err
	}
	created := []map[string]string{}
	for i, b := range batch {
		name, price := b.S("name"), b.N("rate")
		key := strings.ToLower(name)
		capacity, e := strconv.ParseInt(b.N("capacity"), 10, 32)
		msg := fmt.Sprintf("Item %d: ", i+1)
		if _, ok := b["type_code"]; ok {
			return nil, httpx.Bad(msg + "HotelHub assigns the code automatically.")
		}
		if name == "" || strings.ContainsAny(name, "\x00\r\n\t") || b.S("id") != "" {
			return nil, httpx.Bad(msg + "Enter a room type name.")
		}
		if names[key] {
			return nil, httpx.Conflict(msg + "This room type already exists.")
		}
		if !priceFormat.MatchString(price) || strings.Trim(price, "0.") == "" || e != nil || capacity < 1 {
			return nil, httpx.Bad(msg + "Check the nightly price and guest capacity.")
		}
		names[key] = true
		var code string
		code, highest = nextCode(name, used, highest)
		if code == "" {
			return nil, httpx.Conflict(msg + "All codes for this prefix are taken. Use a different name.")
		}
		if _, err := x.Exec(c, sqlPostRoomTypesInsert, s.Tenant, s.Hotel, name, price, int32(capacity), code); err != nil {
			return nil, err
		}
		created = append(created, map[string]string{"name": name, "type_code": code})
	}
	return map[string]any{"ok": true, "after": map[string]any{"types": created}}, nil
}

func importRooms(c context.Context, x pgx.Tx, s access.Scope, b request.Input) (any, error) {
	if !access.Has(s, "rooms.create") {
		return nil, httpx.Denied()
	}
	rows, err := importRows(b)
	if err != nil {
		return nil, err
	}
	if err := database.LockHotel(c, x, s.Tenant, s.Hotel); err != nil {
		return nil, err
	}
	for i, row := range rows {
		number, code, floor := row.S("number"), row.S("type_code"), row.S("floor")
		msg := fmt.Sprintf("Item %d: ", i+1)
		if number == "" || !roomTypeCode.MatchString(code) || strings.ContainsAny(number+floor, "\x00\r\n\t") {
			return nil, httpx.Bad(msg + "Check room number, code and floor.")
		}
		tag, e := x.Exec(c, `INSERT INTO rooms(tenant_id,hotel_id,type_id,number,floor)
   SELECT tenant_id,hotel_id,id,$4,$5 FROM room_types
   WHERE tenant_id=$1 AND hotel_id=$2 AND type_code=$3 AND active
   AND NOT EXISTS (SELECT 1 FROM rooms WHERE tenant_id=$1 AND hotel_id=$2 AND lower(trim(number))=lower($4))
   ON CONFLICT DO NOTHING`, s.Tenant, s.Hotel, code, number, floor)
		if e != nil {
			return nil, e
		}
		if tag.RowsAffected() != 1 {
			return nil, httpx.Conflict(msg + "Room already exists or type code is unavailable at this hotel. No rooms saved.")
		}
	}
	return map[string]any{"ok": true, "after": map[string]any{"rooms": rows}}, nil
}
