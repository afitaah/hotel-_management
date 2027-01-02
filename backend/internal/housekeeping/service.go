package housekeeping

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func PostRoomReady(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	if e := database.LockHotel(c, x, t, h); e != nil {
		return nil, e
	}
	v, e := database.Exec(c, x, sqlPostRoomReadyUpdate, t, h, b.S("id"))
	if e != nil {
		return nil, e
	}
	_, e = x.Exec(c, sqlPostRoomReadyUpdate2, t, h, b.S("id"))
	return v, e
}

func GetHousekeeping(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	worker := ""
	if access.Has(s, "housekeeping.assigned") {
		worker = s.User.ID
	}
	return database.List(c, x, sqlGetHousekeepingSelect, t, h, worker, s.User.ID)
}

func GetStaff(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	if access.Has(s, "housekeeping.assigned") {
		return []any{}, nil
	}
	return database.List(c, x, sqlGetStaffSelect, s.Tenant, s.Hotel, s.User.ID)
}

func PostHousekeeping(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	if e := database.LockHotel(c, x, t, h); e != nil {
		return nil, e
	}
	status := b.S("status")
	assignee := strings.TrimSpace(b.S("assignee"))
	if status == "" {
		status = "PENDING"
	}
	if status != "PENDING" && status != "IN_PROGRESS" && status != "DONE" {
		return nil, httpx.Bad("Unknown housekeeping status.")
	}
	// Managers may advance an assigned room without replacing the cleaner.
	// Other cleaners can only advance their own tasks.
	supervisor := access.Has(s, "housekeeping.assign")
	id := b.S("assignee_id")
	if access.Has(s, "housekeeping.assigned") || (supervisor && id == "") {
		if status == "PENDING" || assignee != "" || id != "" {
			return nil, httpx.Denied()
		}
		// When acting for another employee, require the assignee and status
		// shown on screen. The update checks both under the same hotel lock.
		if !supervisor || b.S("expected_assignee_id") == "" || b.S("expected_status") == "" {
			var mine bool
			if err := x.QueryRow(c, `SELECT EXISTS(SELECT FROM housekeeping_tasks
             WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3 AND assignee='staff:'||$4::text)`,
				t, h, b.S("id"), s.User.ID).Scan(&mine); err != nil {
				return nil, err
			}
			if !mine {
				return nil, httpx.Denied()
			}
		}
	} else if id != "" {
		ok, err := access.MemberCanEnterHotel(c, x, t, id, h)
		if err != nil {
			return nil, err
		}
		if !ok {
			return nil, httpx.Bad("Choose an active employee at this hotel.")
		}
		assignee = "staff:" + id
	} else if strings.HasPrefix(assignee, "staff:") {
		return nil, httpx.Denied()
	}
	if supervisor && id != "" {
		var same bool
		if err := x.QueryRow(c, `SELECT EXISTS(SELECT FROM housekeeping_tasks WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3 AND status=$4)`, t, h, b.S("id"), status).Scan(&same); err != nil {
			return nil, err
		}
		if !same {
			return nil, httpx.Denied()
		}
	}
	var room string
	expected := b.S("expected_assignee")
	if oldID := b.S("expected_assignee_id"); oldID != "" {
		expected = "staff:" + oldID
	}
	e := x.QueryRow(c, sqlPostHousekeepingUpdate, t, h, b.S("id"), status, assignee,
		b.S("expected_status"), expected).Scan(&room)
	if errors.Is(e, pgx.ErrNoRows) {
		return nil, httpx.Conflict("This task has changed. Refresh Housekeeping to check its status.")
	}
	if e != nil {
		return nil, e
	}
	if status == "DONE" {
		return database.Exec(c, x, sqlPostHousekeepingUpdate2, t, h, room)
	}
	return map[string]bool{"ok": true}, nil
}
