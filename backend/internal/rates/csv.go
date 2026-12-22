package rates

import (
	"crypto/sha256"
	"encoding/csv"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

const (
	maxImportRows = 5000
	maxRangeDays  = 366
	dateFormat    = "2006-01-02"
)

var tariffColumns = []string{"hotel_code", "room_type_id", "room_type", "rate", "currency", "effective_from", "effective_to"}

type csvRate struct {
	line      int
	hotelCode string
	typeID    string
	typeName  string
	rate      string
	currency  string
	from      string
	until     string
}

type importError struct {
	Row     int    `json:"row"`
	Field   string `json:"field"`
	Message string `json:"message"`
}

func normalizeNewlines(s string) string {
	return strings.ReplaceAll(strings.ReplaceAll(s, "\r\n", "\n"), "\r", "\n")
}

func contentHash(csvText string) string {
	sum := sha256.Sum256([]byte(strings.TrimPrefix(normalizeNewlines(csvText), "\ufeff")))
	return hex.EncodeToString(sum[:])
}

func parseImportCSV(csvText string) ([]csvRate, []importError) {
	csvText = strings.TrimPrefix(normalizeNewlines(csvText), "\ufeff")
	if !utf8.ValidString(csvText) || strings.ContainsRune(csvText, 0) {
		return nil, []importError{{1, "", "Use a UTF-8 CSV file."}}
	}
	r := csv.NewReader(strings.NewReader(csvText))
	r.TrimLeadingSpace = true
	header, err := r.Read()
	if err != nil {
		return nil, []importError{{1, "", "A valid CSV header is required."}}
	}
	indices := map[string]int{}
	var issues []importError
	for i, h := range header {
		key := strings.ToLower(strings.TrimSpace(h))
		if _, exists := indices[key]; exists {
			issues = append(issues, importError{1, key, "Column appears more than once."})
		}
		indices[key] = i
	}
	for _, key := range []string{"hotel_code", "rate", "currency", "effective_from"} {
		if _, ok := indices[key]; !ok {
			issues = append(issues, importError{1, key, "Required column is missing."})
		}
	}
	_, hasTypeID := indices["room_type_id"]
	_, hasTypeName := indices["room_type"]
	if !hasTypeID && !hasTypeName {
		issues = append(issues, importError{1, "room_type_id", "Add a room_type_id or room_type column."})
	}
	if len(issues) > 0 {
		return nil, issues
	}
	var rows []csvRate
	for count := 0; ; count++ {
		rec, err := r.Read()
		if err == io.EOF {
			break
		}
		if count >= maxImportRows {
			return nil, []importError{{1, "", fmt.Sprintf("Import exceeds the %d-row limit.", maxImportRows)}}
		}
		var parseErr *csv.ParseError
		if errors.As(err, &parseErr) {
			issues = append(issues, importError{parseErr.StartLine, "", "Invalid CSV row or column count."})
			continue
		}
		line, _ := r.FieldPos(0)
		get := func(key string) string {
			if i, ok := indices[key]; ok {
				return strings.TrimSpace(rec[i])
			}
			return ""
		}
		rows = append(rows, csvRate{
			line: line, hotelCode: strings.ToUpper(get("hotel_code")), typeID: get("room_type_id"),
			typeName: get("room_type"), rate: get("rate"), currency: strings.ToUpper(get("currency")),
			from: get("effective_from"), until: get("effective_to"),
		})
	}
	if len(rows) == 0 && len(issues) == 0 {
		issues = append(issues, importError{1, "", "Add at least one tariff row."})
	}
	return rows, issues
}

var moneyPattern = regexp.MustCompile(`^[0-9]+(\.[0-9]{1,2})?$`)

func parseMoney(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if !moneyPattern.MatchString(raw) {
		return "", fmt.Errorf("Use a non-negative decimal rate with up to two decimal places.")
	}
	whole, fraction, _ := strings.Cut(raw, ".")
	whole = strings.TrimLeft(whole, "0")
	if len(whole) > 12 {
		return "", fmt.Errorf("Rate exceeds the maximum of 999999999999.99.")
	}
	if whole == "" {
		whole = "0"
	}
	return whole + "." + fraction + strings.Repeat("0", 2-len(fraction)), nil
}

func parseDate(raw string) (time.Time, error) {
	for _, layout := range []string{dateFormat, "02/01/2006"} {
		if t, err := time.Parse(layout, strings.TrimSpace(raw)); err == nil && t.Year() > 0 {
			return t, nil
		}
	}
	return time.Time{}, fmt.Errorf("Use YYYY-MM-DD or DD/MM/YYYY.")
}

type dateRange struct {
	From  string `json:"effective_from"`
	Until string `json:"effective_to"`
}

func tariffRange(from, until string) (dateRange, []string, string, error) {
	start, err := parseDate(from)
	if err != nil {
		return dateRange{}, nil, "effective_from", err
	}
	end := start.AddDate(0, 0, 1)
	if until != "" {
		end, err = parseDate(until)
		if err != nil {
			return dateRange{}, nil, "effective_to", err
		}
	}
	if !end.After(start) {
		return dateRange{}, nil, "effective_to", fmt.Errorf("End date must be after the start date.")
	}
	if end.Year() > 9999 || end.After(start.AddDate(0, 0, maxRangeDays)) {
		return dateRange{}, nil, "effective_to", fmt.Errorf("Date range cannot exceed %d nights or extend past year 9999.", maxRangeDays)
	}
	dates := make([]string, 0, int(end.Sub(start).Hours()/24))
	for day := start; day.Before(end); day = day.AddDate(0, 0, 1) {
		dates = append(dates, day.Format(dateFormat))
	}
	return dateRange{start.Format(dateFormat), end.Format(dateFormat)}, dates, "", nil
}

// Escape cells that a spreadsheet could interpret as formulas.
func csvSafe(value string) string {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return value
	}
	first, _ := utf8.DecodeRuneInString(value)
	switch trimmed[0] {
	case '=', '+', '-', '@':
		return "'" + value
	}
	if unicode.IsControl(first) {
		return "'" + value
	}
	return value
}

func csvDocument(header []string, records [][]string) string {
	var output strings.Builder
	w := csv.NewWriter(&output)
	_ = w.Write(header)
	for _, row := range records {
		for i, cell := range row {
			row[i] = csvSafe(cell)
		}
		_ = w.Write(row)
	}
	w.Flush()
	return output.String()
}

func templateCSV(hotelCode, currency, businessDate string, types []typeInfo) string {
	rows := make([][]string, 0, len(types))
	for _, roomType := range types {
		rows = append(rows, []string{hotelCode, roomType.id, roomType.name, roomType.rate, currency, businessDate, ""})
	}
	return csvDocument(tariffColumns, rows)
}
