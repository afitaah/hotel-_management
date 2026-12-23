package rates

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

type importPlan struct {
	HotelCode string          `json:"hotel_code"`
	Currency  string          `json:"currency"`
	Rows      []importPreview `json:"rows"`
}

type importPreview struct {
	dateRange
	Row          int               `json:"row"`
	TypeID       string            `json:"type_id"`
	RoomType     string            `json:"room_type"`
	Rate         string            `json:"rate"`
	BaseRate     string            `json:"base_rate"`
	Nights       int               `json:"nights"`
	Action       string            `json:"action"`
	OldRates     map[string]string `json:"old_rates"`
	CalendarHash string            `json:"calendar_hash"`
}

type importSummary struct {
	Rows      int `json:"rows"`
	Create    int `json:"create"`
	Update    int `json:"update"`
	Unchanged int `json:"unchanged"`
	Errors    int `json:"errors"`
}

func GetRatesTemplate(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	hotel, err := hotelContext(c, x, s)
	if err != nil {
		return nil, err
	}
	types, err := loadTypes(c, x, s)
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"filename":     "tariff-import-template.csv",
		"content_type": "text/csv; charset=utf-8",
		"csv":          templateCSV(hotel.code, hotel.currency, hotel.pricingDate, types),
		"hotel_code":   hotel.code,
		"currency":     hotel.currency,
	}, nil
}

func GetRateImports(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	return database.List(c, x, sqlGetImports, s.Tenant, s.Hotel)
}

func GetRatesImportErrors(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	id := canonicalID(b.S("batch_id"))
	if id == "" {
		return nil, httpx.Bad("Select a valid import batch.")
	}
	var raw string
	err := x.QueryRow(c, sqlImportErrors, s.Tenant, s.Hotel, id).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, httpx.Problem{Code: 404, Message: "Import batch was not found."}
	}
	if err != nil {
		return nil, err
	}
	var issues []importError
	if err := json.Unmarshal([]byte(raw), &issues); err != nil {
		return nil, err
	}
	rows := make([][]string, 0, len(issues))
	for _, issue := range issues {
		rows = append(rows, []string{strconv.Itoa(issue.Row), issue.Field, issue.Message})
	}
	return map[string]any{
		"filename":     "tariff-import-errors.csv",
		"content_type": "text/csv; charset=utf-8",
		"csv":          csvDocument([]string{"row", "field", "message"}, rows),
	}, nil
}

func PostRatesImportPreview(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	csvText := b.S("csv")
	if csvText == "" {
		return nil, httpx.Bad("CSV content is required.")
	}
	if len(csvText) > 900_000 {
		return nil, httpx.Bad("CSV file is too large.")
	}
	filename := b.S("filename")
	if filename == "" {
		filename = "upload.csv"
	}
	reason := b.S("reason")
	if len(filename) > 512 || utf8.RuneCountInString(reason) > 500 {
		return nil, httpx.Bad("File name or reason is too long.")
	}
	hotel, err := hotelContext(c, x, s)
	if err != nil {
		return nil, err
	}
	hash := contentHash(csvText)
	exists, err := alreadyImported(c, x, s, hash)
	if err != nil {
		return nil, err
	}
	if exists {
		return nil, httpx.Conflict("This CSV has already been imported.")
	}
	types, err := loadTypes(c, x, s)
	if err != nil {
		return nil, err
	}
	byID := map[string]typeInfo{}
	byName := map[string][]typeInfo{}
	for _, roomType := range types {
		byID[roomType.id] = roomType
		name := strings.ToLower(roomType.name)
		byName[name] = append(byName[name], roomType)
	}

	inputs, issues := parseImportCSV(csvText)
	if issues == nil {
		issues = []importError{}
	}
	plan := importPlan{HotelCode: hotel.code, Currency: hotel.currency, Rows: []importPreview{}}
	summary := importSummary{Rows: len(inputs)}
	type rateKey struct{ typeID, day string }
	seen := map[rateKey]int{}
	for _, input := range inputs {
		row, days, issue := validateTariffRow(input, hotel, byID, byName)
		if issue != nil {
			issues = append(issues, *issue)
			continue
		}
		overlap := 0
		for _, day := range days {
			if overlap = seen[rateKey{row.TypeID, day}]; overlap != 0 {
				break
			}
		}
		if overlap != 0 {
			issues = append(issues, importError{
				Row: input.line, Field: "effective_from",
				Message: "Dates overlap with row " + strconv.Itoa(overlap) + " for this room type.",
			})
			continue
		}
		current, err := calendarRates(c, x, s, row.TypeID, row.dateRange)
		if err != nil {
			return nil, err
		}
		create, update, unchanged := 0, 0, 0
		for _, day := range days {
			seen[rateKey{row.TypeID, day}] = input.line
			old := current[day]
			if !old.active {
				create++
				continue
			}
			row.OldRates[day] = old.rate
			if old.rate == row.Rate {
				unchanged++
			} else {
				update++
			}
		}
		switch {
		case create > 0 && update > 0:
			row.Action = "create and update"
		case create > 0:
			row.Action = "create"
		case update > 0:
			row.Action = "update"
		default:
			row.Action = "unchanged"
		}
		row.CalendarHash = calendarHash(days, current, row.BaseRate)
		summary.Create += create
		summary.Update += update
		summary.Unchanged += unchanged
		plan.Rows = append(plan.Rows, row)
	}
	summary.Errors = len(issues)
	planJSON, err := json.Marshal(plan)
	if err != nil {
		return nil, err
	}
	errorJSON, err := json.Marshal(issues)
	if err != nil {
		return nil, err
	}
	var batchID string
	err = x.QueryRow(c, sqlInsertBatch,
		s.Tenant, s.Hotel, filename, hash, reason, summary.Rows,
		summary.Create, summary.Update, summary.Unchanged, summary.Errors,
		string(planJSON), string(errorJSON), s.User.ID,
	).Scan(&batchID)
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"batch_id": batchID, "content_hash": hash, "filename": filename,
		"summary": summary, "preview": plan.Rows, "errors": issues,
		"can_commit": summary.Errors == 0 && (summary.Create+summary.Update) > 0,
	}, nil
}

func validateTariffRow(input csvRate, hotel pricingHotel, byID map[string]typeInfo, byName map[string][]typeInfo) (importPreview, []string, *importError) {
	invalid := func(field, message string) (importPreview, []string, *importError) {
		return importPreview{}, nil, &importError{input.line, field, message}
	}
	if input.hotelCode != strings.ToUpper(hotel.code) && input.hotelCode != strings.ToUpper(csvSafe(hotel.code)) {
		return invalid("hotel_code", "Hotel code must match the selected property ("+hotel.code+").")
	}
	if input.currency != hotel.currency {
		return invalid("currency", "Currency must be "+hotel.currency+".")
	}
	var roomType typeInfo
	if input.typeID != "" {
		roomType = byID[canonicalID(input.typeID)]
		if roomType.id == "" {
			return invalid("room_type_id", "Room type ID is unknown or inactive at this property.")
		}
	} else {
		matches := byName[strings.ToLower(input.typeName)]
		if len(matches) > 1 {
			return invalid("room_type", "More than one room type matches this name. Use room_type_id from the template.")
		}
		if len(matches) == 0 {
			return invalid("room_type", "Room type is unknown or inactive at this property.")
		}
		roomType = matches[0]
	}
	rate, err := parseMoney(input.rate)
	if err != nil {
		return invalid("rate", err.Error())
	}
	if rate == "0.00" {
		return invalid("rate", "Use Schedule rates to approve a complimentary night individually.")
	}
	window, days, field, err := tariffRange(input.from, input.until)
	if err != nil {
		return invalid(field, err.Error())
	}
	if window.From < hotel.pricingDate {
		return invalid("effective_from", "Rate starts before the first editable hotel date ("+hotel.pricingDate+").")
	}
	return importPreview{
		dateRange: window, Row: input.line, TypeID: roomType.id, RoomType: roomType.name,
		Rate: rate, BaseRate: roomType.rate, Nights: len(days), OldRates: map[string]string{},
	}, days, nil
}

func PostRatesImportCommit(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	batchID := canonicalID(b.S("batch_id"))
	if batchID == "" {
		return nil, httpx.Bad("Select a valid import batch.")
	}
	if !b.B("confirm") {
		return nil, httpx.Bad("Confirm the reviewed tariff import before applying it.")
	}
	reason := b.S("reason")
	if !validReason(reason) {
		return nil, httpx.Bad(reasonMessage)
	}
	hotel, err := lockPricingHotel(c, x, s)
	if err != nil {
		return nil, err
	}
	var hash, status, filename, raw, actor string
	var creates, updates, issueCount int
	err = x.QueryRow(c, sqlLoadBatch, s.Tenant, s.Hotel, batchID).Scan(
		&hash, &status, &filename, &creates, &updates, &issueCount, &raw, &actor,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, httpx.Problem{Code: 404, Message: "Import batch was not found."}
	}
	if err != nil {
		return nil, err
	}
	if actor != s.User.ID {
		return nil, httpx.Denied()
	}
	if status == "committed" {
		return map[string]any{"ok": true, "batch_id": batchID, "status": status, "idempotent": true}, nil
	}
	if status != "preview" || issueCount != 0 || creates+updates == 0 {
		return nil, httpx.Conflict("A clean preview with rate changes is required before committing.")
	}
	exists, err := alreadyImported(c, x, s, hash)
	if err != nil {
		return nil, err
	}
	if exists {
		return nil, httpx.Conflict("This CSV has already been imported.")
	}
	stale := httpx.Conflict("Rates or hotel details changed after preview. Validate the CSV again before committing.")
	var plan importPlan
	if err := json.Unmarshal([]byte(raw), &plan); err != nil || len(plan.Rows) == 0 ||
		plan.HotelCode != hotel.code || plan.Currency != hotel.currency {
		return nil, stale
	}

	types := map[string]typeInfo{}
	applied := 0
	for _, row := range plan.Rows {
		window, days, _, err := tariffRange(row.From, row.Until)
		if err != nil || window.From < hotel.pricingDate || row.Rate == "0.00" {
			return nil, stale
		}
		roomType, cached := types[row.TypeID]
		if !cached {
			roomType, err = lookupType(c, x, s, sqlActiveTypeByID, row.TypeID)
			if err != nil {
				return nil, err
			}
			if roomType.id == "" {
				return nil, stale
			}
			types[row.TypeID] = roomType
		}
		current, err := calendarRates(c, x, s, row.TypeID, window)
		if err != nil {
			return nil, err
		}
		if calendarHash(days, current, roomType.rate) != row.CalendarHash {
			return nil, stale
		}
		for _, day := range days {
			old := current[day]
			if old.active && old.rate == row.Rate {
				continue
			}
			if err := writeRate(c, x, s, roomType, day, old, row.Rate, reason, "import", batchID); err != nil {
				return nil, err
			}
			applied++
		}
	}
	if applied != creates+updates {
		return nil, stale
	}
	if _, err := x.Exec(c, sqlCommitBatch, s.Tenant, s.Hotel, batchID, reason, s.User.ID); err != nil {
		return nil, err
	}
	return map[string]any{
		"ok": true, "batch_id": batchID, "status": "committed", "applied": applied,
		"reason": reason, "content_hash": hash, "filename": filename,
	}, nil
}

func alreadyImported(c context.Context, x pgx.Tx, s access.Scope, hash string) (bool, error) {
	var exists bool
	err := x.QueryRow(c, sqlFindCommittedHash, s.Tenant, s.Hotel, hash).Scan(&exists)
	return exists, err
}

func calendarHash(days []string, current map[string]calendarRate, base string) string {
	var snapshot strings.Builder
	for _, day := range days {
		rate := current[day]
		snapshot.WriteString(day)
		snapshot.WriteByte(':')
		snapshot.WriteString(strconv.FormatInt(rate.version, 10))
		snapshot.WriteByte(':')
		snapshot.WriteString(strconv.FormatBool(rate.active))
		snapshot.WriteByte(':')
		snapshot.WriteString(rate.effective(base))
		snapshot.WriteByte('\n')
	}
	return contentHash(snapshot.String())
}
