package roles

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func TestBranchRoleBatch(t *testing.T) {
	if os.Getenv("HMS_TEST_PG") != "1" {
		t.Skip("local PostgreSQL required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	cfg, err := pgx.ParseConfig("")
	if err != nil || cfg.Host != "127.0.0.1" {
		t.Fatal("local PostgreSQL required")
	}
	cfg.RuntimeParams["search_path"] = "pg_temp,pg_catalog"
	db, err := pgx.ConnectConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close(ctx)
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := db.Exec(ctx, q, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`CREATE TEMP TABLE roles(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid DEFAULT gen_random_uuid(),title text,system_role boolean DEFAULT false,code text,template_code text);
 INSERT INTO roles(title) VALUES('Reception');
 CREATE TEMP TABLE hotels AS SELECT gen_random_uuid() id,tenant_id,true active FROM roles;
 CREATE TEMP TABLE users AS SELECT gen_random_uuid() id,true active FROM generate_series(1,12);
 CREATE TEMP TABLE memberships AS SELECT id user_id,(SELECT tenant_id FROM roles) tenant_id,true active FROM users;
 CREATE TEMP TABLE permissions(code text);
 INSERT INTO permissions VALUES('dashboard.view'),('rooms.view'),('guests.create');
 CREATE TEMP TABLE role_permissions AS SELECT tenant_id,id role_id,code2 permission_code FROM roles CROSS JOIN (VALUES ('dashboard.view'),('guests.create')) p(code2);
 CREATE TEMP TABLE assignments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid,user_id uuid,role_id uuid,hotel_id uuid);`)
	var role string
	var users []string
	s := access.Scope{Mode: access.ModePlatformManagement, ManagementCaps: map[string]bool{access.CapAccessDelegate: true}, Perm: map[string]bool{"roles.view": true, "roles.assign": true, "roles.update": true, "roles.revoke": true}}
	err = db.QueryRow(ctx, `SELECT r.id::text,r.tenant_id::text,h.id::text,ARRAY(SELECT id::text FROM users) FROM roles r CROSS JOIN hotels h`).Scan(&role, &s.Tenant, &s.Hotel, &users)
	if err != nil {
		t.Fatal(err)
	}
	b := request.Input{"title": field("Reception"), "role_id": field(role), "hotel_id": field(s.Hotel), "expected_permissions": field([]string{"dashboard.view", "guests.create"}), "allow": field([]string{"rooms.view"}), "add": field(users)}
	run := func(want int) {
		t.Helper()
		tx, err := db.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback(ctx)
		if b.S("user_id") != "" {
			_, err = PostTeamRoles(ctx, tx, s, "team-roles", b)
		} else {
			_, err = PostAccess(ctx, tx, s, "role-access", b)
		}
		if want == 200 {
			if err != nil {
				t.Fatal(err)
			}
			if err = tx.Commit(ctx); err != nil {
				t.Fatal(err)
			}
			return
		}
		var p httpx.Problem
		if !errors.As(err, &p) || p.Code != want {
			t.Fatalf("want %d got %v", want, err)
		}
	}
	s.Perm["roles.update"] = false
	run(403)
	s.Perm["roles.update"] = true
	exec("UPDATE roles SET system_role=true")
	run(403)
	exec("UPDATE roles SET system_role=false")
	exec("UPDATE memberships SET active=false WHERE user_id=$1", users[11])
	run(400)
	// The ineligible member must roll back the entire batch, including the page edit.
	exec("UPDATE memberships SET active=true")
	run(200)
	run(409)
	var ids []string
	err = db.QueryRow(ctx, "SELECT array_agg(id::text) FROM assignments").Scan(&ids)
	if err != nil || len(ids) != 12 {
		t.Fatalf("unexpected assignments %v %v", ids, err)
	}
	delete(b, "add")
	delete(b, "allow")
	b["expected_assignments"] = field(ids)
	b["expected_permissions"] = field([]string{"guests.create", "rooms.view", "dashboard.view"})
	b["deny"] = field([]string{"guests.create"})
	run(400)
	exec("INSERT INTO assignments(tenant_id,user_id,role_id) SELECT tenant_id,gen_random_uuid(),id FROM roles")
	b["deny"] = field([]string{"rooms.view"})
	run(409)
	delete(b, "deny")
	b["remove"] = field(ids)
	run(200)
	var remaining int
	if err = db.QueryRow(ctx, "SELECT count(*) FROM assignments WHERE hotel_id IS NULL").Scan(&remaining); err != nil || remaining != 1 {
		t.Fatal("company assignment changed", err)
	}

	// A Team edit has its own per-member snapshot, including inherited roles.
	change := teamChange{Role: role, Title: "Reception", Permissions: []string{"dashboard.view", "guests.create", "rooms.view"}}
	b = request.Input{"hotel_id": field(s.Hotel), "user_id": field(users[0]), "expected_assignments": field([]string{}), "changes": field([]teamChange{change})}
	s.Perm["roles.assign"] = false
	run(403)
	s.Perm["roles.assign"] = true
	exec("UPDATE roles SET system_role=true")
	run(403)
	exec("UPDATE roles SET system_role=false")
	run(200)
	run(409)
	var key string
	if err = db.QueryRow(ctx, "SELECT id::text FROM assignments WHERE user_id=$1", users[0]).Scan(&key); err != nil {
		t.Fatal(err)
	}
	b["expected_assignments"] = field([]string{key})
	change.Remove = true
	b["changes"] = field([]teamChange{change})
	run(400)
	b["confirm_last"] = field(true)
	exec("UPDATE roles SET title='Edited'")
	run(409)
	exec("UPDATE roles SET title='Reception'")
	run(200)
	run(409)
}
