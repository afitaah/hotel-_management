package rates

import (
	"context"
	"errors"
	"strconv"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func GetRates(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	from := b.S("from")
	if from != "" {
		day, err := parseDate(from)
		if err != nil {
			return nil, httpx.Bad(err.Error())
		}
		from = day.Format(dateFormat)
	}
	days := 30
	if raw := b.S("days"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > 366 {
			return nil, httpx.Bad("Choose a calendar range of 1 to 366 days.")
		}
		days = n
	}
	return database.List(c, x, sqlGetRatesSelect, s.Tenant, s.Hotel, from, days)
}

func GetRateHistory(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	return database.List(c, x, sqlGetHistory, s.Tenant, s.Hotel)
}

func PostRates(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	typeID := canonicalID(b.S("type_id"))
	if typeID == "" {
		return nil, httpx.Bad("Select a valid room type.")
	}
	rate, err := parseMoney(b.N("rate"))
	if err != nil {
		return nil, httpx.Bad(err.Error())
	}
	from := b.S("effective_from")
	source := "schedule"
	if from == "" {
		from = b.S("stay_date")
		source = "manual"
	}
	window, dates, _, err := tariffRange(from, b.S("effective_to"))
	if err != nil {
		return nil, httpx.Bad(err.Error())
	}
	if rate == "0.00" {
		if !access.Has(s, "reservations.rate_override") {
			return nil, httpx.Denied()
		}
		if !b.B("approve_zero") || len(dates) != 1 {
			return nil, httpx.Bad("Confirm a complimentary rate for one night only.")
		}
	}
	reason := b.S("reason")
	if !validReason(reason) {
		return nil, httpx.Bad(reasonMessage)
	}
	hotel, err := lockPricingHotel(c, x, s)
	if err != nil {
		return nil, err
	}
	if window.From < hotel.pricingDate {
		return nil, httpx.Conflict("Rates cannot be changed before the first editable hotel date (" + hotel.pricingDate + ").")
	}
	roomType, err := lookupType(c, x, s, sqlActiveTypeByID, typeID)
	if err != nil {
		return nil, err
	}
	if roomType.id == "" {
		return nil, httpx.Bad("Room type was not found or is retired.")
	}
	current, err := calendarRates(c, x, s, typeID, window)
	if err != nil {
		return nil, err
	}
	if _, supplied := b["expected_version"]; supplied {
		version, err := strconv.ParseInt(b.N("expected_version"), 10, 64)
		if err != nil || version < 1 || len(dates) != 1 {
			return nil, httpx.Bad("Choose a single dated rate and a valid version.")
		}
		if !current[window.From].active || current[window.From].version != version {
			return nil, httpx.Conflict("This rate changed. Refresh the rates before editing.")
		}
	}

	changed := 0
	for _, day := range dates {
		old := current[day]
		if old.active && old.rate == rate {
			continue
		}
		permission := "rates.create"
		if old.active {
			permission = "rates.update"
		}
		if !access.Has(s, permission) {
			return nil, httpx.Denied()
		}
		if err := writeRate(c, x, s, roomType, day, old, rate, reason, source, ""); err != nil {
			return nil, err
		}
		changed++
	}
	return map[string]any{
		"ok": true, "type_id": typeID, "type_name": roomType.name,
		"effective_from": window.From, "effective_to": window.Until,
		"rate": rate, "changed": changed, "unchanged": len(dates) - changed, "reason": reason,
	}, nil
}

func PostRatesRetire(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	typeID := canonicalID(b.S("type_id"))
	if typeID == "" {
		return nil, httpx.Bad("Select a valid room type.")
	}
	window, _, _, err := tariffRange(b.S("stay_date"), "")
	if err != nil {
		return nil, httpx.Bad(err.Error())
	}
	version, err := strconv.ParseInt(b.N("expected_version"), 10, 64)
	if err != nil || version < 1 {
		return nil, httpx.Bad("A valid rate version is required.")
	}
	reason := b.S("reason")
	if !validReason(reason) {
		return nil, httpx.Bad(reasonMessage)
	}
	hotel, err := lockPricingHotel(c, x, s)
	if err != nil {
		return nil, err
	}
	if window.From <= hotel.pricingDate {
		return nil, httpx.Conflict("Only rates after the first editable hotel date can be retired.")
	}
	roomType, err := lookupType(c, x, s, sqlRateTypeByID, typeID)
	if err != nil {
		return nil, err
	}
	if roomType.id == "" {
		return nil, httpx.Bad("Room type was not found.")
	}
	current, err := calendarRates(c, x, s, typeID, window)
	if err != nil {
		return nil, err
	}
	tag, err := x.Exec(c, sqlRetireRate, s.Tenant, s.Hotel, typeID, window.From, version)
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() == 0 {
		return nil, httpx.Conflict("This rate changed or was already retired. Refresh the rates before retiring it.")
	}
	old := current[window.From].rate
	if err := recordPrice(c, x, s, typeID, window.From, old, roomType.rate, reason, "retire", ""); err != nil {
		return nil, err
	}
	return map[string]any{
		"ok": true, "type_id": typeID, "type_name": roomType.name, "stay_date": window.From,
		"old_rate": old, "rate": roomType.rate, "reason": reason,
	}, nil
}

const reasonMessage = "Enter a reason between 3 and 500 characters."

func validReason(reason string) bool {
	length := utf8.RuneCountInString(reason)
	return length >= 3 && length <= 500
}

type typeInfo struct {
	id   string
	name string
	rate string
}

type pricingHotel struct {
	code        string
	pricingDate string
	currency    string
	active      bool
}

type calendarRate struct {
	rate    string
	version int64
	active  bool
}

func canonicalID(raw string) string {
	var id pgtype.UUID
	if raw == "" || id.Scan(raw) != nil {
		return ""
	}
	return id.String()
}

func hotelContext(c context.Context, x pgx.Tx, s access.Scope) (pricingHotel, error) {
	var h pricingHotel
	err := x.QueryRow(c, sqlHotelContext, s.Tenant, s.Hotel).Scan(&h.code, &h.pricingDate, &h.currency, &h.active)
	if errors.Is(err, pgx.ErrNoRows) {
		return pricingHotel{}, httpx.Bad("Hotel was not found.")
	}
	return h, err
}

func lockPricingHotel(c context.Context, x pgx.Tx, s access.Scope) (pricingHotel, error) {
	if err := database.LockHotel(c, x, s.Tenant, s.Hotel); err != nil {
		return pricingHotel{}, err
	}
	h, err := hotelContext(c, x, s)
	if err == nil && !h.active {
		return pricingHotel{}, httpx.Conflict("Hotel is inactive. Reactivate it before changing rates.")
	}
	return h, err
}

func lookupType(c context.Context, x pgx.Tx, s access.Scope, query, id string) (typeInfo, error) {
	var t typeInfo
	err := x.QueryRow(c, query, s.Tenant, s.Hotel, id).Scan(&t.id, &t.name, &t.rate)
	if errors.Is(err, pgx.ErrNoRows) {
		return typeInfo{}, nil
	}
	return t, err
}

func loadTypes(c context.Context, x pgx.Tx, s access.Scope) ([]typeInfo, error) {
	rows, err := x.Query(c, sqlActiveTypes, s.Tenant, s.Hotel)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var types []typeInfo
	for rows.Next() {
		var t typeInfo
		if err := rows.Scan(&t.id, &t.name, &t.rate); err != nil {
			return nil, err
		}
		types = append(types, t)
	}
	return types, rows.Err()
}

func calendarRates(c context.Context, x pgx.Tx, s access.Scope, typeID string, dates dateRange) (map[string]calendarRate, error) {
	rows, err := x.Query(c, sqlCalendarRates, s.Tenant, s.Hotel, typeID, dates.From, dates.Until)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	rates := map[string]calendarRate{}
	for rows.Next() {
		var day string
		var rate calendarRate
		if err := rows.Scan(&day, &rate.rate, &rate.version, &rate.active); err != nil {
			return nil, err
		}
		rates[day] = rate
	}
	return rates, rows.Err()
}

func (r calendarRate) effective(baseRate string) string {
	if r.active {
		return r.rate
	}
	return baseRate
}

func writeRate(c context.Context, x pgx.Tx, s access.Scope, t typeInfo, day string, previous calendarRate, rate, reason, source, batch string) error {
	if _, err := x.Exec(c, sqlUpsertRate, s.Tenant, s.Hotel, t.id, day, rate); err != nil {
		return err
	}
	return recordPrice(c, x, s, t.id, day, previous.effective(t.rate), rate, reason, source, batch)
}

func recordPrice(c context.Context, x pgx.Tx, s access.Scope, typeID, day, old, rate, reason, source, batch string) error {
	_, err := x.Exec(c, sqlInsertHistory, s.Tenant, s.Hotel, typeID, day, old, rate, reason, source, batch, s.User.ID)
	return err
}
