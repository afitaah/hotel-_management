package nightaudit

import (
	"context"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/billing"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func GetNightAudit(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	return database.List(c, x, sqlGetNightAuditSelect, t, h)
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
	e := x.QueryRow(c, sqlPostNightAuditSelect, t, h).Scan(&date, &blockers)
	if e != nil {
		return nil, e
	}
	if b.S("date") != date {
		return nil, httpx.Conflict("Business date changed. Refresh before closing.")
	}
	if blockers > 0 {
		return nil, httpx.Conflict("Resolve today's arrivals and departures before closing.")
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
