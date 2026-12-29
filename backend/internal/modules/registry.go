package modules

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

const sqlRegistryList = `SELECT m.code,m.title,m.core,m.ready,
  coalesce((SELECT jsonb_agg(d.depends_on ORDER BY d.depends_on) FROM module_dependencies d WHERE d.module_code=m.code),'[]'::jsonb) dependencies,
  coalesce((SELECT jsonb_agg(p.code ORDER BY p.code) FROM permissions p WHERE p.module_code=m.code AND p.code <> 'hotels.create'),'[]'::jsonb) permissions,
  coalesce((SELECT jsonb_agg(n.route ORDER BY n.route) FROM menus n WHERE n.module_code=m.code AND n.route IS NOT NULL AND n.route <> '/staff'),'[]'::jsonb) routes
FROM modules m ORDER BY m.core DESC,m.title,m.code`

const sqlRegistryModule = `SELECT m.title,m.core,m.ready,
  ARRAY(SELECT depends_on FROM module_dependencies WHERE module_code=m.code ORDER BY depends_on)
FROM modules m WHERE m.code=$1`

const sqlRegistryInvalidDependency = `SELECT EXISTS (
  SELECT 1 FROM unnest($1::text[]) AS d(code)
  LEFT JOIN modules m ON m.code=d.code
  WHERE m.code IS NULL OR ($2::boolean AND (NOT m.core OR NOT m.ready))
)`

const sqlRegistryHasCycle = `WITH RECURSIVE reachable(code) AS (
  SELECT depends_on FROM module_dependencies WHERE module_code=$1
  UNION
  SELECT d.depends_on FROM module_dependencies d JOIN reachable r ON r.code=d.module_code
)
SELECT EXISTS (SELECT 1 FROM reachable WHERE code=$1)`

const sqlRegistryActivationConflict = `SELECT EXISTS (
  SELECT 1 FROM tenant_modules WHERE tenant_id=$1 AND module_code=$2 AND enabled AND entitled
) AND EXISTS (` + sqlMissingDeps + `)`

func ListRegistry(c context.Context, x pgx.Tx) (json.RawMessage, error) {
	return database.List(c, x, sqlRegistryList)
}

// Registry and tenant module changes lock the same rows before validating dependencies.
func LockRegistry(c context.Context, x pgx.Tx) error {
	_, err := x.Exec(c, `SELECT code FROM modules ORDER BY code FOR UPDATE`)
	return err
}

func UpdateRegistry(c context.Context, x pgx.Tx, b request.Input) (any, error) {
	code, title := b.S("code"), b.S("title")
	if code == "" || title == "" {
		return nil, httpx.Bad("Choose a module and provide its display name.")
	}
	if err := LockRegistry(c, x); err != nil {
		return nil, err
	}
	var core, ready bool
	var current []string
	var previousTitle string
	err := x.QueryRow(c, sqlRegistryModule, code).Scan(&previousTitle, &core, &ready, &current)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, httpx.Bad("Unknown registered module.")
	}
	if err != nil {
		return nil, err
	}
	nextDependencies := current
	if raw, supplied := b["dependencies"]; supplied {
		var selected []string
		if err := json.Unmarshal(raw, &selected); err != nil || selected == nil {
			return nil, httpx.Bad("Choose dependencies from the module registry.")
		}
		for i := range selected {
			selected[i] = strings.TrimSpace(selected[i])
		}
		slices.Sort(selected)
		selected = slices.Compact(selected)
		if !slices.Equal(current, selected) {
			if err := updateDependencies(c, x, code, core, ready, selected); err != nil {
				return nil, err
			}
		}
		nextDependencies = selected
	}
	if _, err := database.Exec(c, x, `UPDATE modules SET title=$2 WHERE code=$1`, code, title); err != nil {
		return nil, err
	}
	return map[string]any{
		"ok": true, "code": code,
		"before": map[string]any{"title": previousTitle, "dependencies": current},
		"after":  map[string]any{"title": title, "dependencies": nextDependencies},
	}, nil
}

func updateDependencies(c context.Context, x pgx.Tx, code string, core, ready bool, selected []string) error {
	var invalid bool
	if err := x.QueryRow(c, sqlRegistryInvalidDependency, selected, core).Scan(&invalid); err != nil {
		return err
	}
	if invalid {
		return httpx.Bad("Choose registered dependencies. Core modules require ready core dependencies.")
	}
	if slices.Contains(selected, code) {
		return httpx.Bad("A module cannot depend on itself.")
	}
	if _, err := x.Exec(c, `DELETE FROM module_dependencies WHERE module_code=$1`, code); err != nil {
		return err
	}
	if _, err := x.Exec(c, `INSERT INTO module_dependencies(module_code,depends_on) SELECT $1,unnest($2::text[])`, code, selected); err != nil {
		return err
	}
	var cycle bool
	if err := x.QueryRow(c, sqlRegistryHasCycle, code).Scan(&cycle); err != nil {
		return err
	}
	if cycle {
		return httpx.Bad("Module dependencies cannot form a cycle.")
	}
	if ready {
		return assertExistingActivations(c, x, code)
	}
	return nil
}

func assertExistingActivations(c context.Context, x pgx.Tx, code string) error {
	rows, err := x.Query(c, `SELECT id::text FROM tenants ORDER BY id`)
	if err != nil {
		return err
	}
	tenants, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	for _, tenant := range tenants {
		if err := database.SetTenant(c, x, tenant); err != nil {
			return err
		}
		var conflict bool
		if err := x.QueryRow(c, sqlRegistryActivationConflict, tenant, code).Scan(&conflict); err != nil {
			return err
		}
		if conflict {
			return httpx.Conflict("A business has this module enabled without the proposed dependencies.")
		}
	}
	return nil
}
