package platform

import (
	"context"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"hms.local/backend/internal/auth"
	"hms.local/backend/internal/config"
)

func TestPlatformBranch(t *testing.T) {
	if os.Getenv("HMS_TEST_PG") != "1" {
		t.Skip("requires local PostgreSQL")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	cfg, err := pgxpool.ParseConfig("")
	if err != nil || cfg.ConnConfig.Host != "127.0.0.1" {
		t.Fatal("local PostgreSQL required")
	}
	cfg.MaxConns = 1
	cfg.ConnConfig.RuntimeParams["search_path"] = "pg_temp,pg_catalog"
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := db.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`CREATE TEMP TABLE users AS SELECT gen_random_uuid() id,'Operator'::text AS name,true platform_admin,false must_change_password,'ET'::text platform_country,true active;
 CREATE TEMP TABLE sessions(token_hash text,user_id uuid,expires_at timestamptz,last_seen_at timestamptz,created_at timestamptz);
 CREATE TEMP TABLE platform_capabilities(user_id uuid,capability text);
 CREATE TEMP TABLE tenants(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),country text,timezone text,active bool,smoke_test bool);
 INSERT INTO tenants(country,timezone,active,smoke_test) VALUES('ET','Africa/Addis_Ababa',true,false);
 CREATE TEMP TABLE hotels(id uuid DEFAULT gen_random_uuid(),tenant_id uuid,name text,code text,tax_rate numeric,business_date date,unique(tenant_id,code));
 CREATE TEMP TABLE audit_logs(tenant_id uuid,user_id uuid,action text,target text,hotel_id uuid,mode text,detail jsonb,reason text,request_id text)`)
	exec("INSERT INTO sessions SELECT $1,id,now()+interval '1 hour',now(),now() FROM users", auth.TokenHash("fixture"))
	var id string
	if err := db.QueryRow(ctx, "SELECT id::text FROM tenants").Scan(&id); err != nil {
		t.Fatal(err)
	}
	s := Service{DB: db, Auth: &auth.Service{DB: db}, Deployment: config.Deployment{Country: "ET"}}
	post := func(code, tax, management string, want int) {
		t.Helper()
		body := fmt.Sprintf(`{"tenant_id":%q,"name":"Dire Dawa","code":%q,"tax_rate":%q}`, id, code, tax)
		r := httptest.NewRequest("POST", "/api/platform/branches", strings.NewReader(body)).WithContext(ctx)
		r.Header.Set("Authorization", "Bearer fixture")
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("X-Management-Session", management)
		r.SetPathValue("op", "branches")
		w := httptest.NewRecorder()
		s.Handle(w, r)
		if w.Code != want {
			t.Fatalf("want %d got %d %s", want, w.Code, w.Body.String())
		}
	}
	post("dir", "5", "", 403)
	exec("INSERT INTO platform_capabilities SELECT id,'tenants.manage' FROM users")
	post("dir", "5", "limited", 403)
	exec("UPDATE tenants SET country='SO'")
	post("dir", "5", "", 403)
	exec("UPDATE tenants SET country='ET',active=false")
	post("dir", "5", "", 409)
	exec("UPDATE tenants SET active=true,smoke_test=true")
	post("dir", "5", "", 409)
	exec("UPDATE tenants SET smoke_test=false")
	post("bad code", "5", "", 400)
	post("dir", "100.1", "", 400)
	post("dir", "5", "", 200)
	post("DIR", "5", "", 409)
	var ok bool
	err = db.QueryRow(ctx, `SELECT (SELECT count(*) FROM hotels)=1 AND (SELECT count(*) FROM audit_logs)=1 AND EXISTS(
 SELECT 1 FROM hotels h JOIN audit_logs a ON a.hotel_id=h.id AND a.tenant_id=h.tenant_id
 WHERE h.tenant_id=$1 AND h.code='DIR' AND h.tax_rate=5 AND a.action='branch.create'
 AND h.business_date=(now() AT TIME ZONE 'Africa/Addis_Ababa')::date)`, id).Scan(&ok)
	if err != nil || !ok {
		t.Fatalf("branch or audit mismatch %v", err)
	}
}
