package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"slices"
	"sort"
	"strconv"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/navigation"
	"hms.local/backend/internal/request"
)

// The backup runner supplies an isolated cluster, a fresh password and a private output directory.
// Only the encrypted result leaves the runner. Console output contains aggregate counts only.
func TestStaffRestoreAudit(t *testing.T) {
	path := os.Getenv("HMS_DRILL_OUTPUT")
	if path == "" {
		t.Skip("requires isolated restore")
	}
	if os.Getenv("PGUSER") != "hotelhub_drill" || os.Getenv("PGHOST") != "127.0.0.1" {
		t.Fatal("unexpected drill environment")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	db, err := pgx.Connect(ctx, "host=127.0.0.1 dbname=hotelhub_test user=hotelhub_drill sslmode=disable")
	check := func(err error) {
		t.Helper()
		if err != nil {
			var pg *pgconn.PgError
			if errors.As(err, &pg) {
				t.Fatalf("database error %s", pg.Code)
			}
			t.Fatalf("audit error %T", err)
		}
	}
	check(err)
	defer db.Close(context.Background())
	var local bool
	check(db.QueryRow(ctx, "SELECT current_database()='hotelhub_test' AND session_user='hotelhub_drill' AND inet_server_addr()='127.0.0.1'").Scan(&local))
	if !local {
		t.Fatal("refusing non-drill connection")
	}
	snapshot := func(probe bool) []byte {
		sites := map[string]any{}
		for _, site := range []struct{ schema, role, other string }{{"site_et", "hms_app", "site_so"}, {"site_so", "hms_so", "site_et"}} {
			tx, err := db.Begin(ctx)
			check(err)
			defer tx.Rollback(ctx)
			_, err = tx.Exec(ctx, "SET LOCAL search_path TO "+site.schema+",public")
			check(err)
			var isolated bool
			check(tx.QueryRow(ctx, `SELECT NOT has_schema_privilege($1::text,$2::text,'USAGE') AND NOT EXISTS
    (SELECT FROM pg_roles WHERE rolname=$1 AND (rolsuper OR rolbypassrls))`, site.role, site.other).Scan(&isolated))
			if !isolated {
				t.Fatal("site role isolation failed")
			}
			siteData := map[string]any{}
			sites[site.schema] = siteData
			for _, table := range []string{"roles", "role_permissions", "assignments", "user_permission_grants", "user_delegations", "tenant_modules", "tenant_menus", "modules", "menus", "permissions", "memberships", "hotels", "tenants", "users"} {
				var data json.RawMessage
				fields := "*"
				switch table {
				case "permissions":
					table += " WHERE code NOT IN ('expenses.edit','expenses.rename','reports.financial.view','reports.financial.export')"
				case "users":
					fields = "id,active,platform_country,platform_admin"
				case "hotels":
					fields = "id,tenant_id,active,disabled_modules"
				case "tenants":
					fields = "id,country,active"
				case "memberships":
					fields = "tenant_id,user_id,active"
				}
				check(tx.QueryRow(ctx, "SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)::text),'[]') FROM (SELECT "+fields+" FROM "+table+") x").Scan(&data))
				siteData[table] = data
			}
			var counts json.RawMessage
			check(tx.QueryRow(ctx, `SELECT jsonb_build_object('roles',(SELECT count(*) FROM roles),
    'protected',(SELECT count(*) FROM roles WHERE system_role),'assignments',(SELECT count(*) FROM assignments),
    'business_wide',(SELECT count(*) FROM assignments WHERE hotel_id IS NULL),
    'inactive_memberships',(SELECT count(*) FROM memberships m JOIN users u ON u.id=m.user_id WHERE NOT m.active OR NOT u.active),
    'grants',(SELECT count(*) FROM user_permission_grants WHERE revoked_at IS NULL),
    'revoked',(SELECT count(*) FROM user_permission_grants WHERE revoked_at IS NOT NULL),
    'delegations',(SELECT count(*) FROM user_delegations),'audit_rows',(SELECT count(*) FROM audit_logs),
    'unused',(SELECT count(*) FROM roles r WHERE NOT EXISTS (SELECT FROM assignments a WHERE a.role_id=r.id)),
    'cashier_pairs',(SELECT count(*) FROM roles a JOIN roles b ON a.tenant_id=b.tenant_id WHERE a.code='CASHIER' AND b.code='STAFF_CASHIER'),
    'same_title_groups',(SELECT count(*) FROM (SELECT FROM roles GROUP BY tenant_id,lower(trim(title)) HAVING count(*)>1) d),
    'matching_permission_pairs',(WITH bundles AS (SELECT r.tenant_id,r.id,array_agg(p.permission_code ORDER BY p.permission_code) perms FROM roles r JOIN role_permissions p ON p.role_id=r.id GROUP BY r.tenant_id,r.id)
    SELECT count(*) FROM bundles a JOIN bundles b ON a.tenant_id=b.tenant_id AND a.id<b.id AND a.perms=b.perms))`).Scan(&counts))
			siteData["counts"] = counts
			var ledger json.RawMessage
			check(tx.QueryRow(ctx, `SELECT jsonb_build_object(
'entries',(SELECT count(*) FROM folio_entries),
'guest_accounts',(SELECT count(*) FROM folios),
'closed',(SELECT count(*) FROM folios WHERE closed),
'expenses',(SELECT count(*) FROM hotel_expenses),
'entries_by_day',(SELECT jsonb_agg(q ORDER BY q.tenant_id,q.hotel_id,q.business_date,q.kind) FROM
 (SELECT tenant_id,hotel_id,business_date,kind,sum(amount) total FROM folio_entries GROUP BY 1,2,3,4) q),
'expenses_by_day',(SELECT jsonb_agg(q ORDER BY q.tenant_id,q.hotel_id,q.business_date,q.currency) FROM
 (SELECT tenant_id,hotel_id,business_date,currency,sum(amount) total FROM hotel_expenses WHERE void_at IS NULL GROUP BY 1,2,3,4) q))`).Scan(&ledger))
			siteData["ledger"] = ledger
			for _, table := range []string{"reservations", "folios", "folio_entries", "hotel_expenses", "hotel_expense_categories", "audit_logs"} {
				var digest string
				check(tx.QueryRow(ctx, "SELECT md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY md5(to_jsonb(t)::text)),'')) FROM "+table+" t").Scan(&digest))
				siteData[table+"_digest"] = digest
			}
			if probe {
				t.Logf("%s %s", site.schema, counts)
			}
			type account struct {
				Tenant, Hotel, User string
				Cashier, Platform   bool
			}
			rows, err := tx.Query(ctx, `SELECT DISTINCT h.tenant_id::text,h.id::text,a.user_id::text,
     coalesce(bool_or(r.code IN ('CASHIER','STAFF_CASHIER')),false),bool_or(u.platform_admin)
     FROM hotels h JOIN assignments a ON a.tenant_id=h.tenant_id AND (a.hotel_id IS NULL OR a.hotel_id=h.id)
     JOIN roles r ON r.id=a.role_id AND r.tenant_id=a.tenant_id
     JOIN users u ON u.id=a.user_id
     GROUP BY h.tenant_id,h.id,a.user_id ORDER BY 1,2,3`)
			check(err)
			accounts, err := pgx.CollectRows(rows, pgx.RowToStructByPos[account])
			check(err)
			_, err = tx.Exec(ctx, "SET LOCAL ROLE "+site.role)
			check(err)
			effective := []any{}
			stats := map[string]int{"assigned_scopes": len(accounts)}
			for _, a := range accounts {
				s, err := access.Resolve(ctx, tx, access.Identity{ID: a.User, Platform: a.Platform}, a.Tenant, a.Hotel)
				if err != nil {
					var problem httpx.Problem
					if !errors.As(err, &problem) || problem.Code != 403 {
						check(err)
					}
					stats["ineligible"]++
					continue
				}
				menus, err := navigation.LoadMenus(ctx, tx, a.Tenant, a.Hotel, "en")
				check(err)
				routes := []string{}
				for _, m := range navigation.FilterMenus(menus, s.Perm, false) {
					if route, ok := m["route"].(string); ok && route != "" {
						routes = append(routes, route)
					}
				}
				sort.Strings(routes)
				before, proposed := access.FinancialPolicy(s.Perm, false), access.FinancialPolicy(s.Perm, true)
				for name, pair := range map[string][2]bool{
					"edit": {before.Edit, proposed.Edit}, "rename": {before.Rename, proposed.Rename},
					"reports": {before.Reports, proposed.Reports}, "expense_reports": {before.ExpenseReports, proposed.ExpenseReports},
					"export": {before.Export, proposed.Export}, "expense_export": {before.ExportExpenses, proposed.ExportExpenses},
				} {
					if pair[0] && !pair[1] {
						stats["would_lose_"+name]++
					}
					if !pair[0] && pair[1] {
						stats["would_gain_"+name]++
					}
				}
				effective = append(effective, map[string]any{"scope": a, "finance_before": before, "finance_proposed": proposed, "permissions": s.Perm, "sources": s.ScopeByPerm, "routes": routes})
				stats["eligible"]++
				if a.Cashier {
					stats["cashier"]++
					if slices.Contains(routes, "/folios") {
						stats["cashier_menu"]++
					}
					for _, p := range []string{"folios.view", "payments.collect", "folios.charge", "folios.reverse", "payments.refund", "expenses.void"} {
						if s.Perm[p] {
							stats[p]++
						}
					}
					if probe && s.Perm["folios.view"] {
						probeAccounts(t, ctx, tx, s, stats)
					}
				}
			}
			if probe {
				t.Logf("%s %v", site.schema, stats)
			}
			siteData["effective"] = effective
			check(tx.Rollback(ctx))
		}
		data, err := json.Marshal(sites)
		check(err)
		return data
	}
	first := snapshot(true)
	if !bytes.Equal(first, snapshot(false)) {
		t.Fatal("baseline changed after rollback")
	}
	// Rehearse only in the disposable cluster guarded above.
	t.Setenv("HMS_ENV", "production")
	for _, site := range []struct{ schema, role string }{{"site_et", "hms_app"}, {"site_so", "hms_so"}} {
		tx, err := db.Begin(ctx)
		check(err)
		defer tx.Rollback(ctx)
		_, err = tx.Exec(ctx, "SET LOCAL search_path TO "+site.schema)
		check(err)
		for _, file := range []string{"finance-permissions", "staff-editor"} {
			body, e := os.ReadFile("../../../db/" + file + ".inc")
			check(e)
			for range 2 {
				_, err = tx.Exec(ctx, string(body))
				check(err)
			}
		}
		_, err = tx.Exec(ctx, "GRANT SELECT ON staff_editor_release TO "+site.role)
		check(err)
		var count int
		check(tx.QueryRow(ctx, "SELECT count(*) FROM permissions WHERE code IN ('expenses.edit','expenses.rename','reports.financial.view','reports.financial.export')").Scan(&count))
		if count != 4 {
			t.Fatal("incomplete catalog")
		}
		var tenant, hotel, uid string
		check(tx.QueryRow(ctx, `SELECT h.tenant_id::text,h.id::text,a.user_id::text FROM hotels h JOIN assignments a ON h.tenant_id=a.tenant_id AND (a.hotel_id IS NULL OR h.id=a.hotel_id)
        JOIN memberships m ON m.tenant_id=a.tenant_id AND m.user_id=a.user_id JOIN users u ON u.id=a.user_id
        JOIN roles r ON r.id=a.role_id WHERE h.active AND u.active AND m.active AND r.code='HOTEL_OWNER' ORDER BY h.id LIMIT 1`).Scan(&tenant, &hotel, &uid))
		for _, stage := range []string{"off", "pilot", "rollback", "all"} {
			_, err = tx.Exec(ctx, "UPDATE staff_editor_release SET enabled=$1,pilot=CASE WHEN $2 THEN $3::uuid END", stage == "all", stage == "pilot", hotel)
			check(err)
			_, err = tx.Exec(ctx, "SET LOCAL ROLE "+site.role)
			check(err)
			s, e := access.Resolve(ctx, tx, access.Identity{ID: uid}, tenant, hotel)
			check(e)
			if !s.Perm["dashboard.view"] {
				t.Fatal("owner lost dashboard")
			}
			result, e := dispatch(ctx, tx, s, "GET", "settings", request.Input{})
			check(e)
			if result.(map[string]any)["staff_editor"] != (stage == "pilot" || stage == "all") {
				t.Fatal("editor rollout mismatch")
			}
			_, err = tx.Exec(ctx, "RESET ROLE")
			check(err)
		}
		check(tx.Commit(ctx))
		t.Log(site.schema, "owner, pilot, rollback and expansion verified")
	}
	if !bytes.Equal(first, snapshot(false)) {
		t.Fatal("migration changed existing data or access")
	}
	t.Log("existing records, ledger totals and effective permissions match")
	check(os.WriteFile(path, first, 0600))
}

func probeAccounts(t *testing.T, ctx context.Context, tx pgx.Tx, s access.Scope, stats map[string]int) {
	raw, err := dispatch(ctx, tx, s, "GET", "folios", request.Input{})
	if err != nil {
		t.Fatal("cashier ledger read failed")
	}
	var entries []struct {
		ID, Status string
		Balance    float64
		Closed     bool
	}
	if json.Unmarshal(raw.(json.RawMessage), &entries) != nil {
		t.Fatal("ledger data")
	}
	seen := map[string]bool{}
	for _, row := range entries {
		if row.Closed && (row.Status == "CANCELLED" || row.Status == "NO_SHOW") {
			continue
		}
		state := "settled"
		switch {
		case row.Closed:
			state = "closed"
		case row.Balance > 0:
			state = "due"
		case row.Balance < 0:
			state = "credit"
		}
		key := state + "_" + row.Status
		stats[key]++
		if seen[key] {
			continue
		}
		seen[key] = true
		checkPost := func(parent pgx.Tx, op string) string {
			sub, err := parent.Begin(ctx)
			if err != nil {
				t.Fatal("probe savepoint")
			}
			_, err = dispatch(ctx, sub, s, "POST", op, probePayload(row.ID, "0.01", op))
			if sub.Rollback(ctx) != nil {
				t.Fatal("probe rollback")
			}
			if err == nil {
				return "allowed"
			}
			var p httpx.Problem
			if !errors.As(err, &p) {
				t.Fatalf("probe failed %T", err)
			}
			return strconv.Itoa(p.Code)
		}
		for _, op := range []string{"charge", "payment"} {
			stats[key+"_"+op+"_"+checkPost(tx, op)]++
		}
		if key != "due_CHECKED_IN" || !s.Perm["payments.collect"] || !s.Perm["folios.charge"] {
			continue
		}
		fixture, err := tx.Begin(ctx)
		if err != nil {
			t.Fatal("fixture savepoint")
		}
		_, err = dispatch(ctx, fixture, s, "POST", "payment", probePayload(row.ID, strconv.FormatFloat(row.Balance, 'f', 2, 64), "settle"))
		if err != nil {
			t.Fatal("could not prepare settled fixture")
		}
		if checkPost(fixture, "payment") != "409" || checkPost(fixture, "charge") != "allowed" {
			t.Fatal("settled account mismatch")
		}
		tag, err := fixture.Exec(ctx, "UPDATE folios SET closed=true WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3", s.Tenant, s.Hotel, row.ID)
		if err != nil || tag.RowsAffected() != 1 {
			t.Fatal("closed fixture")
		}
		if checkPost(fixture, "payment") != "409" || checkPost(fixture, "charge") != "409" {
			t.Fatal("closed account mismatch")
		}
		if fixture.Rollback(ctx) != nil {
			t.Fatal("fixture rollback")
		}
		stats["settled_and_closed_verified"]++
	}
}

func probePayload(id, amount, op string) request.Input {
	payload := request.Input{}
	for k, v := range map[string]string{"id": id, "amount": amount, "description": "Isolated role check", "category": "CASH", "reference": "DRILL-" + op} {
		payload[k], _ = json.Marshal(v)
	}
	return payload
}
