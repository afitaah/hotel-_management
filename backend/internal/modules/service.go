package modules

import (
	"context"
	"errors"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func PostModule(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	if !access.PermissionTenantWide(s, "modules.manage") {
		return nil, httpx.Bad("Business-wide modules.manage is required to change module activation.")
	}
	code := strings.TrimSpace(b.S("code"))
	enabled := b.B("enabled")
	if code == "" {
		return nil, httpx.Bad("Module code is required.")
	}
	if value := string(b["enabled"]); value != "true" && value != "false" {
		return nil, httpx.Bad("Choose whether to turn this service on or off.")
	}
	if err := LockRegistry(c, x); err != nil {
		return nil, err
	}
	// Special pricing is a branch preference within the core Rooms service.
	if op == "branch-module" && code == "SPECIAL_PRICING" {
		if s.Hotel == "" || b.S("hotel_id") != s.Hotel {
			return nil, httpx.Denied()
		}
		return changeBranch(c, x, s, b, code, enabled)
	}
	var title string
	var core, ready, entitled, currentlyEnabled bool
	e := x.QueryRow(c, sqlModuleMeta, t, code).Scan(&code, &title, &core, &ready, &entitled, &currentlyEnabled)
	if errors.Is(e, pgx.ErrNoRows) {
		return nil, httpx.Bad("Unknown module.")
	}
	if e != nil {
		return nil, e
	}
	if core {
		return nil, httpx.Bad("Core modules cannot be disabled.")
	}
	if op == "branch-module" {
		if b.S("hotel_id") != s.Hotel || s.Hotel == "" {
			return nil, httpx.Denied()
		}
		if !ready || !entitled || !currentlyEnabled {
			return nil, httpx.Bad("Enable this service for the company first.")
		}
		return changeBranch(c, x, s, b, code, enabled)
	}
	if _, ok := b["hotel_id"]; ok {
		return nil, httpx.Bad("Use branch settings to change a single hotel.")
	}
	if expected, ok := b["expected_enabled"]; ok && string(expected) != strconv.FormatBool(currentlyEnabled) {
		return nil, httpx.Conflict("This service changed. Refresh the page to see its current status.")
	}
	if !ready {
		return nil, httpx.Bad("Planned modules cannot be activated until they are ready.")
	}
	if !entitled {
		return nil, httpx.Bad("This module is not entitled for the business. Ask a platform administrator to allocate it.")
	}
	if enabled {
		rs, err := x.Query(c, sqlMissingDeps, t, code)
		if err != nil {
			return nil, err
		}
		var missing []string
		for rs.Next() {
			var dep string
			if err = rs.Scan(&dep); err != nil {
				rs.Close()
				return nil, err
			}
			missing = append(missing, dep)
		}
		rs.Close()
		if err = rs.Err(); err != nil {
			return nil, err
		}
		if len(missing) > 0 {
			return nil, httpx.Bad("Turn on " + strings.Join(missing, ", ") + " first.")
		}
	} else if currentlyEnabled {
		if err := AssertSafeToDeactivate(c, x, t, code); err != nil {
			return nil, err
		}
	}
	if _, err := database.Exec(c, x, sqlPostModuleUpsert, t, code, enabled); err != nil {
		return nil, err
	}
	return map[string]any{
		"ok":     true,
		"before": map[string]any{"code": code, "enabled": currentlyEnabled, "entitled": entitled},
		"after":  map[string]any{"code": code, "enabled": enabled, "entitled": entitled},
	}, nil
}
