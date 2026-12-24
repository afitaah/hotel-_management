package platform

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"hms.local/backend/internal/auth"
	"hms.local/backend/internal/config"
)

// A single connection with a temporary-only search path keeps all test
// sessions, postings and permission changes separate from application data.
func TestRevenueReport(t *testing.T) {
	if os.Getenv("HMS_TEST_PG") != "1" {
		t.Skip("set HMS_TEST_PG=1 with local PG* variables")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	cfg, err := pgxpool.ParseConfig("")
	if err != nil {
		t.Fatal(err)
	}
	if cfg.ConnConfig.Host != "127.0.0.1" {
		t.Fatal("local PostgreSQL required")
	}
	cfg.MaxConns = 1
	cfg.ConnConfig.RuntimeParams["search_path"] = "pg_temp,pg_catalog"
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	exec := func(q string, params ...any) {
		t.Helper()
		if _, err := db.Exec(ctx, q, params...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`CREATE TEMP TABLE users AS SELECT gen_random_uuid() id, 'Test'::text AS name,
	true platform_admin, false must_change_password, 'ET'::text platform_country, true active;
	CREATE TEMP TABLE sessions(token_hash text,user_id uuid,expires_at timestamptz,last_seen_at timestamptz,created_at timestamptz);
	CREATE TEMP TABLE platform_capabilities AS SELECT id user_id,'tenants.manage'::text capability FROM users;
	CREATE TEMP TABLE tenants(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),country text,smoke_test bool,
	name text,currency text,active bool DEFAULT true,created_at timestamptz DEFAULT now());
	INSERT INTO tenants(country,smoke_test,name,currency) VALUES ('ET',false,'A','ETB'),('ET',true,'Test','ETB'),('SO',false,'B','USD');
	CREATE TEMP TABLE hotels(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid,name text,code text,
	active bool DEFAULT true,business_date date DEFAULT '2024-03-02');
	INSERT INTO hotels(tenant_id,name,code) SELECT id,name,'101' FROM tenants;
	CREATE TEMP TABLE night_audits AS SELECT tenant_id,id hotel_id,day::date business_date FROM hotels
	CROSS JOIN generate_series(date '2024-02-01',date '2024-03-01',interval '1 day') day;
	CREATE TEMP TABLE folio_entries AS SELECT tenant_id,id hotel_id,kind,category,amount::numeric(14,2),day::date business_date
	FROM hotels CROSS JOIN (VALUES ('CHARGE','ROOM',1000,'2024-02-29'),('CHARGE','EXTRA',200,'2024-02-29'),
	('CHARGE','TAX',150,'2024-02-29'),('PAYMENT','CASH',500,'2024-02-29'),('PAYMENT','CASH',-500,'2024-03-01'))
	AS e(kind,category,amount,day)`)
	exec("INSERT INTO sessions SELECT $1,id,now()+interval '1 hour',now(),now() FROM users", auth.TokenHash("fixture"))
	s := Service{DB: db, Auth: &auth.Service{DB: db}, Deployment: config.Deployment{Country: "ET"}}
	get := func(month string, status int) []byte {
		t.Helper()
		req := httptest.NewRequest("GET", "/api/platform/revenue?month="+month, nil).WithContext(ctx)
		req.Header.Set("Authorization", "Bearer fixture")
		req.SetPathValue("op", "revenue")
		w := httptest.NewRecorder()
		s.Handle(w, req)
		if w.Code != status {
			t.Fatalf("want %d got %d %s", status, w.Code, w.Body.String())
		}
		return w.Body.Bytes()
	}
	get("2024-02", 403)
	exec("INSERT INTO platform_capabilities SELECT id,'hotel_sales.view' FROM users")
	get("2024-13", 400)
	get("2024-02&country=SO", 403)
	for _, tc := range []struct {
		month, sales, tax, paid string
		days                    int
	}{
		{"2024-02", "1200.00", "150.00", "500.00", 29},
		{"2024-03", "0", "0", "-500.00", 1},
	} {
		var report struct {
			Businesses [][]struct {
				Name, Sales, Tax, Collected string
				Closed                      int `json:"closed_days"`
			}
		}
		if err := json.Unmarshal(get(tc.month, 200), &report); err != nil {
			t.Fatal(err)
		}
		if len(report.Businesses) != 1 || len(report.Businesses[0]) != 1 {
			t.Fatal("country or smoke-test isolation failed")
		}
		h := report.Businesses[0][0]
		if h.Name != "A" || h.Sales != tc.sales || h.Tax != tc.tax || h.Collected != tc.paid || h.Closed != tc.days {
			t.Fatalf("%s: %+v", tc.month, h)
		}
	}
	exec("UPDATE users SET platform_admin=false")
	get("2024-02", 403)
}
