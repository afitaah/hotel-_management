package modules

import (
	"context"
	"errors"
	"strconv"

	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

// A missing column means this site still uses company settings during a rolling upgrade.
const branchState = `SELECT to_jsonb(h) ? 'disabled_modules',
 NOT (coalesce(to_jsonb(h)->'disabled_modules','[]'::jsonb) ? $3::text)
 FROM hotels h WHERE tenant_id=$1 AND id=$2 AND active FOR UPDATE`

const branchBlocker = `SELECT m.title
 FROM module_dependencies d
 JOIN modules m ON m.code=CASE WHEN $4 THEN d.depends_on ELSE d.module_code END
 LEFT JOIN tenant_modules tm ON tm.tenant_id=$1 AND tm.module_code=m.code
 JOIN hotels h ON h.tenant_id=$1 AND h.id=$2
 WHERE (CASE WHEN $4 THEN d.module_code ELSE d.depends_on END)=$3
 AND (m.ready AND coalesce(tm.entitled AND tm.enabled,false)
      AND NOT (m.code=ANY(h.disabled_modules))) <> $4
 ORDER BY m.title LIMIT 1`

// PostModule holds the registry lock, so company activation cannot race this change.
func changeBranch(c context.Context, x pgx.Tx, s access.Scope, b request.Input, code string, enabled bool) (any, error) {
	var supported, current bool
	err := x.QueryRow(c, branchState, s.Tenant, s.Hotel, code).Scan(&supported, &current)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, httpx.Denied()
	}
	if err != nil {
		return nil, err
	}
	if !supported {
		return nil, httpx.Bad("Branch settings require database migration 32.")
	}
	if string(b["expected_enabled"]) != strconv.FormatBool(current) || current == enabled {
		return nil, httpx.Conflict("This branch setting changed. Refresh and try again.")
	}
	var title string
	err = x.QueryRow(c, branchBlocker, s.Tenant, s.Hotel, code, enabled).Scan(&title)
	if err == nil {
		if enabled {
			return nil, httpx.Bad("Turn on " + title + " at this branch first.")
		}
		return nil, httpx.Bad("Turn off " + title + " at this branch first.")
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}
	if !enabled {
		if err = assertNoPendingWork(c, x, s.Tenant, code, &s.Hotel); err != nil {
			return nil, err
		}
	}
	_, err = x.Exec(c, `UPDATE hotels SET disabled_modules=CASE WHEN $3 THEN array_remove(disabled_modules,$4::text)
 ELSE array_append(disabled_modules,$4::text) END WHERE tenant_id=$1 AND id=$2`, s.Tenant, s.Hotel, enabled, code)
	if err != nil {
		return nil, err
	}
	return map[string]any{"ok": true,
		"before": map[string]any{"hotel_id": s.Hotel, "code": code, "enabled": current},
		"after":  map[string]any{"hotel_id": s.Hotel, "code": code, "enabled": enabled}}, nil
}
