package nightaudit

import (
	"context"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/billing"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
	"hms.local/backend/internal/reservations"
)

func GetNightAudit(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	if access.Has(s, "folios.view") && access.Has(s, "reservations.view") {
		return database.List(c, x, sqlHistoryWithRooms, t, h)
	}
	return database.List(c, x, sqlGetNightAuditSelect, t, h)
}

func EmptyDays(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t, h := s.Tenant, s.Hotel
	if op == "close-empty-days" {
		if err := database.LockHotel(c, x, t, h); err != nil {
			return nil, err
		}
	}
	var from, next string
	var count int
	if err := x.QueryRow(c, sqlEmptyWindow, t, h).Scan(&from, &next, &count); err != nil {
		return nil, err
	}
	if op == "empty-days" {
		result := map[string]any{"date": from, "next": next, "count": count}
		if count == 0 && access.Has(s, "folios.view") && access.Has(s, "reservations.view") {
			posted, err := database.List(c, x, sqlPostedStays, t, h, from)
			if err != nil {
				return nil, err
			}
			result["posted"] = posted
			charges, err := database.List(c, x, sqlPendingCharges, t, h, from)
			if err != nil {
				return nil, err
			}
			result["charges"] = charges
		}
		return result, nil
	}
	if count < 2 || b.S("date") != from || b.S("next") != next || !b.B("confirm") {
		return nil, httpx.Conflict("Dates or activity changed. Refresh Night audit and review the range.")
	}
	if _, err := x.Exec(c, sqlCloseEmptyDays, t, h, from, next, s.User.ID); err != nil {
		return nil, err
	}
	if _, err := database.Exec(c, x, `UPDATE hotels SET business_date=$3::date WHERE tenant_id=$1 AND id=$2 AND business_date=$4::date`, t, h, next, from); err != nil {
		return nil, err
	}
	return map[string]any{"ok": true, "before": map[string]any{"business_date": from}, "after": map[string]any{"business_date": next, "days_closed": count}}, nil
}

func PostNightAudit(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	u := s.User.ID
	if e := database.LockHotel(c, x, t, h); e != nil {
		return nil, e
	}
	var date string
	var blockers int
	var dayEnded bool
	e := x.QueryRow(c, sqlPostNightAuditSelect, t, h).Scan(&date, &dayEnded, &blockers)
	if e != nil {
		return nil, e
	}
	if b.S("date") != date {
		return nil, httpx.Conflict("Business date changed. Refresh before closing.")
	}
	if blockers > 0 {
		return nil, httpx.Conflict("Resolve today's arrivals and departures before closing.")
	}
	if !dayEnded {
		return nil, httpx.Conflict("Close this date after midnight in the hotel time zone.")
	}
	if e = reservations.RenewFlexible(c, x, s, date); e != nil {
		return nil, e
	}
	if _, e = billing.PostNight(c, x, t, h, u, ""); e != nil {
		return nil, e
	}
	_, e = x.Exec(c, sqlPostNightAuditInsert, t, h, date, u)
	if e != nil {
		return nil, e
	}
	return database.Exec(c, x, sqlPostNightAuditUpdate, t, h)
}
