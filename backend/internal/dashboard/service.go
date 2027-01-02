package dashboard

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func validRange(b request.Input) bool {
	start, e1 := time.Parse(time.DateOnly, b.S("from"))
	end, e2 := time.Parse(time.DateOnly, b.S("to"))
	return e1 == nil && e2 == nil && start.Year() > 0 && !end.Before(start) && !end.After(start.AddDate(0, 0, 365))
}

func activityDates(b request.Input) (bool, error) {
	switch b.S("basis") {
	case "", "business":
		return false, nil
	case "activity":
		return true, nil
	default:
		return false, httpx.Bad("Choose activity or business dates.")
	}
}

func GetDashboard(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	f := access.Finance(s)
	activity, err := activityDates(b)
	if err != nil {
		return nil, err
	}
	var from, to any
	switch {
	case b.S("period") == "all" && b.S("from") == "" && b.S("to") == "":
		from, to = "0001-01-01", "9999-12-31"
	case b.S("period") != "":
		return nil, httpx.Bad("Choose all time or a date range.")
	case b.S("from") != "" || b.S("to") != "":
		if !validRange(b) {
			return nil, httpx.Bad("Choose a valid period of up to 366 days.")
		}
		from, to = b.S("from"), b.S("to")
	}
	return database.Object(c, x, sqlGetDashboardSelect, t, h, f.Reports, f.ExpenseReports, activity, from, to)
}
