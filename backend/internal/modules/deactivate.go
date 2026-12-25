package modules

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/httpx"
)

// AssertSafeToDeactivate blocks turning a module off when dependents or pending work remain.
func AssertSafeToDeactivate(c context.Context, x pgx.Tx, tenant, code string) error {
	code = strings.TrimSpace(code)
	if code == "" {
		return httpx.Bad("Module code is required.")
	}
	rs, err := x.Query(c, sqlBlockingDependents, tenant, code)
	if err != nil {
		return err
	}
	var blockers []string
	for rs.Next() {
		var dep string
		if err = rs.Scan(&dep); err != nil {
			rs.Close()
			return err
		}
		blockers = append(blockers, dep)
	}
	rs.Close()
	if err = rs.Err(); err != nil {
		return err
	}
	if len(blockers) > 0 {
		return httpx.Bad("Turn off " + strings.Join(blockers, ", ") + " first.")
	}
	return assertNoPendingWork(c, x, tenant, code, nil)
}

func assertNoPendingWork(c context.Context, x pgx.Tx, tenant, code string, hotel *string) error {
	switch code {
	case "HOUSEKEEPING":
		var open int
		if err := x.QueryRow(c, sqlOpenHousekeepingTasks, tenant, hotel).Scan(&open); err != nil {
			return err
		}
		if open > 0 {
			return httpx.Bad("Cannot turn off Housekeeping while open cleaning tasks remain.")
		}
	}
	return nil
}
