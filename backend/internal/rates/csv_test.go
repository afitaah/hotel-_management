package rates

import (
	"reflect"
	"testing"
)

func TestParseMoney(t *testing.T) {
	got, err := parseMoney("1250.5")
	if err != nil || got != "1250.50" {
		t.Fatalf("got %q %v", got, err)
	}
	for _, raw := range []string{"-1", "1,250.00", "1.255", "1/2", "1e4", "NaN", "1000000000000"} {
		if _, err := parseMoney(raw); err == nil {
			t.Errorf("accepted invalid rate %q", raw)
		}
	}
}

func TestTariffRange(t *testing.T) {
	_, dates, _, err := tariffRange("10/12/2026", "2026-12-12")
	if err != nil || !reflect.DeepEqual(dates, []string{"2026-12-10", "2026-12-11"}) {
		t.Fatalf("%v %v", dates, err)
	}
	window, dates, _, err := tariffRange("2026-12-10", "")
	if err != nil || len(dates) != 1 || window.Until != "2026-12-11" {
		t.Fatalf("%+v %v %v", window, dates, err)
	}
	if _, _, field, err := tariffRange("2026-12-10", "2026-12-10"); err == nil || field != "effective_to" {
		t.Fatalf("expected end date error, got %q %v", field, err)
	}
}

func TestCsvSafe(t *testing.T) {
	if csvSafe("=CMD()") != "'=CMD()" {
		t.Fatal("formula injection not escaped")
	}
}

func TestParseImportCSV(t *testing.T) {
	rows, errs := parseImportCSV(`hotel_code,room_type,rate,currency,effective_from,effective_to
JIG,Standard,100.00,ETB,2026-12-10,2026-12-11
`)
	if len(errs) != 0 || len(rows) != 1 {
		t.Fatalf("%v %v", rows, errs)
	}
	if rows[0].hotelCode != "JIG" || rows[0].typeName != "Standard" {
		t.Fatalf("%+v", rows[0])
	}
}

func TestTemplateRoundTrip(t *testing.T) {
	types := []typeInfo{
		{id: "40000000-0000-4000-8000-000000000002", name: "Deluxe, \"Balcony\"", rate: "3500.25"},
		{id: "40000000-0000-4000-8000-000000000003", name: "=1+1", rate: "1500.00"},
	}
	rows, issues := parseImportCSV(templateCSV("ADD", "ETB", "2027-01-01", types))
	if len(issues) != 0 || len(rows) != 2 {
		t.Fatalf("%v %v", rows, issues)
	}
	if rows[0].typeID != types[0].id || rows[0].typeName != types[0].name ||
		rows[0].from != "2027-01-01" || rows[0].until != "" || rows[1].typeName != "'=1+1" {
		t.Fatalf("%+v", rows)
	}
}
