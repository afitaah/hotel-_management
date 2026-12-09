package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type App struct{ db *pgxpool.Pool }
type Identity struct {
	ID       string
	Name     string
	Platform bool
}
type Scope struct {
	User          Identity
	Tenant, Hotel string
	Perm          map[string]bool
}
type Input map[string]json.RawMessage

func (b Input) S(k string) string {
	var v string
	_ = json.Unmarshal(b[k], &v)
	return strings.TrimSpace(v)
}
func (b Input) N(k string) string {
	if v := b.S(k); v != "" {
		return v
	}
	return string(b[k])
}
func (b Input) B(k string) bool     { var v bool; _ = json.Unmarshal(b[k], &v); return v }
func (b Input) A(k string) []string { var v []string; _ = json.Unmarshal(b[k], &v); return v }

type problem struct {
	code int
	msg  string
}

func (p problem) Error() string { return p.msg }
func bad(msg string) error      { return problem{400, msg} }
func denied() error             { return problem{403, "You do not have access to this operation."} }
func conflict(msg string) error { return problem{409, msg} }
func reply(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
func fail(w http.ResponseWriter, e error) {
	var p problem
	var pe *pgconn.PgError
	switch {
	case errors.As(e, &p):
		reply(w, p.code, map[string]string{"error": p.msg})
	case errors.Is(e, pgx.ErrNoRows):
		reply(w, 404, map[string]string{"error": "Record not found or unavailable."})
	case errors.As(e, &pe):
		if pe.Code == "23P01" || pe.Code == "23505" {
			reply(w, 409, map[string]string{"error": "Conflicting record or room is already booked."})
		} else if strings.HasPrefix(pe.Code, "22") || strings.HasPrefix(pe.Code, "23") {
			reply(w, 400, map[string]string{"error": "Invalid data or conflicting reference."})
		} else {
			log.Printf("database error: %v", e)
			reply(w, 500, map[string]string{"error": "Database operation failed."})
		}
	default:
		log.Printf("request error: %v", e)
		reply(w, 500, map[string]string{"error": "Operation failed."})
	}
}
func body(w http.ResponseWriter, r *http.Request) (Input, error) {
	b := Input{}
	if r.Method == "GET" {
		return b, nil
	}
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	if e := json.NewDecoder(r.Body).Decode(&b); e != nil {
		return nil, bad("Invalid JSON request.")
	}
	return b, nil
}
func tokenHash(t string) string { s := sha256.Sum256([]byte(t)); return hex.EncodeToString(s[:]) }
func token() (string, error) {
	v := make([]byte, 32)
	_, e := rand.Read(v)
	return hex.EncodeToString(v), e
}
func (a *App) identity(r *http.Request) (Identity, error) {
	var u Identity
	t := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	if t == "" {
		return u, problem{401, "Sign in required."}
	}
	e := a.db.QueryRow(r.Context(), `SELECT u.id::text,u.name,u.platform_admin FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.active`, tokenHash(t)).Scan(&u.ID, &u.Name, &u.Platform)
	if errors.Is(e, pgx.ErrNoRows) {
		e = problem{401, "Session expired. Sign in again."}
	}
	return u, e
}
func (a *App) login(w http.ResponseWriter, r *http.Request) {
	b, e := body(w, r)
	if e != nil {
		fail(w, e)
		return
	}
	var u Identity
	e = a.db.QueryRow(r.Context(), `SELECT id::text,name,platform_admin FROM users WHERE email=$1 AND active AND password_hash=crypt($2,password_hash)`, strings.ToLower(b.S("email")), b.S("password")).Scan(&u.ID, &u.Name, &u.Platform)
	if errors.Is(e, pgx.ErrNoRows) {
		fail(w, problem{401, "Invalid email or password."})
		return
	}
	if e != nil {
		fail(w, e)
		return
	}
	t, e := token()
	if e == nil {
		_, e = a.db.Exec(r.Context(), `INSERT INTO sessions VALUES($1,$2,now()+interval '8 hours')`, tokenHash(t), u.ID)
	}
	if e != nil {
		fail(w, e)
		return
	}
	reply(w, 200, map[string]any{"token": t, "name": u.Name, "platform": u.Platform})
}
func setTenant(ctx context.Context, tx pgx.Tx, t string) error {
	_, e := tx.Exec(ctx, `SELECT set_config('app.tenant_id',$1,true)`, t)
	return e
}
func list(ctx context.Context, tx pgx.Tx, q string, args ...any) (json.RawMessage, error) {
	var raw []byte
	e := tx.QueryRow(ctx, `SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (`+q+`) x`, args...).Scan(&raw)
	return json.RawMessage(raw), e
}
func obj(ctx context.Context, tx pgx.Tx, q string, args ...any) (json.RawMessage, error) {
	var raw []byte
	e := tx.QueryRow(ctx, `SELECT to_jsonb(x) FROM (`+q+`) x`, args...).Scan(&raw)
	return json.RawMessage(raw), e
}
func exec(ctx context.Context, tx pgx.Tx, q string, args ...any) (any, error) {
	tag, e := tx.Exec(ctx, q, args...)
	if e != nil {
		return nil, e
	}
	if tag.RowsAffected() == 0 {
		return nil, conflict("No matching record, or action is not valid in its current state.")
	}
	return map[string]bool{"ok": true}, nil
}
func (a *App) workspaces(w http.ResponseWriter, r *http.Request) {
	u, e := a.identity(r)
	if e != nil {
		fail(w, e)
		return
	}
	ctx := r.Context()
	rows, e := a.db.Query(ctx, `SELECT t.id::text,t.name FROM memberships m JOIN tenants t ON t.id=m.tenant_id WHERE m.user_id=$1 AND m.active AND t.active ORDER BY t.name`, u.ID)
	if e != nil {
		fail(w, e)
		return
	}
	type T struct{ ID, Name string }
	ts := []T{}
	for rows.Next() {
		var t T
		if e = rows.Scan(&t.ID, &t.Name); e != nil {
			break
		}
		ts = append(ts, t)
	}
	if e == nil {
		e = rows.Err()
	}
	rows.Close()
	if e != nil {
		fail(w, e)
		return
	}
	out := []any{}
	for _, t := range ts {
		tx, e := a.db.Begin(ctx)
		if e != nil {
			fail(w, e)
			return
		}
		e = setTenant(ctx, tx, t.ID)
		var hs json.RawMessage
		if e == nil {
			hs, e = list(ctx, tx, `SELECT h.id,h.name,h.code FROM hotels h WHERE h.tenant_id=$1 AND h.active AND EXISTS(SELECT 1 FROM assignments a WHERE a.tenant_id=h.tenant_id AND a.user_id=$2 AND (a.hotel_id IS NULL OR a.hotel_id=h.id)) ORDER BY h.name`, t.ID, u.ID)
		}
		_ = tx.Rollback(ctx)
		if e != nil {
			fail(w, e)
			return
		}
		out = append(out, map[string]any{"id": t.ID, "name": t.Name, "hotels": hs})
	}
	reply(w, 200, map[string]any{"name": u.Name, "platform": u.Platform, "tenants": out})
}
func scope(ctx context.Context, tx pgx.Tx, u Identity, t, h string) (Scope, error) {
	s := Scope{u, t, h, map[string]bool{}}
	if t == "" || h == "" {
		return s, bad("Select tenant and hotel.")
	}
	if e := setTenant(ctx, tx, t); e != nil {
		return s, e
	}
	var ok bool
	e := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM memberships m JOIN tenants t ON t.id=m.tenant_id JOIN hotels h ON h.tenant_id=t.id WHERE m.tenant_id=$1 AND m.user_id=$2 AND m.active AND t.active AND h.id=$3 AND h.active AND EXISTS(SELECT 1 FROM assignments a WHERE a.tenant_id=m.tenant_id AND a.user_id=m.user_id AND (a.hotel_id IS NULL OR a.hotel_id=h.id)))`, t, u.ID, h).Scan(&ok)
	if e != nil {
		return s, e
	}
	if !ok {
		return s, denied()
	}
	rs, e := tx.Query(ctx, `SELECT DISTINCT p.code FROM assignments a JOIN role_permissions rp ON rp.tenant_id=a.tenant_id AND rp.role_id=a.role_id JOIN permissions p ON p.code=rp.permission_code JOIN tenant_modules tm ON tm.tenant_id=a.tenant_id AND tm.module_code=p.module_code JOIN modules m ON m.code=p.module_code WHERE a.tenant_id=$1 AND a.user_id=$2 AND (a.hotel_id IS NULL OR a.hotel_id=$3) AND tm.enabled AND m.ready AND (p.code NOT IN ('admin.manage','audit.view') OR a.hotel_id IS NULL)`, t, u.ID, h)
	if e != nil {
		return s, e
	}
	defer rs.Close()
	for rs.Next() {
		var p string
		if e = rs.Scan(&p); e != nil {
			return s, e
		}
		s.Perm[p] = true
	}
	return s, rs.Err()
}
func (a *App) tenant(w http.ResponseWriter, r *http.Request) {
	u, e := a.identity(r)
	if e != nil {
		fail(w, e)
		return
	}
	b, e := body(w, r)
	if e != nil {
		fail(w, e)
		return
	}
	ctx := r.Context()
	tx, e := a.db.Begin(ctx)
	if e != nil {
		fail(w, e)
		return
	}
	defer tx.Rollback(ctx)
	s, e := scope(ctx, tx, u, r.Header.Get("X-Tenant"), r.Header.Get("X-Hotel"))
	if e != nil {
		fail(w, e)
		return
	}
	op := r.PathValue("op")
	v, e := dispatch(ctx, tx, s, r.Method, op, b)
	if e == nil && r.Method == "POST" {
		_, e = tx.Exec(ctx, `INSERT INTO audit_logs(tenant_id,user_id,action,target) VALUES($1,$2,$3,$4)`, s.Tenant, u.ID, op, b.S("id"))
	}
	if e == nil {
		e = tx.Commit(ctx)
	}
	if e != nil {
		fail(w, e)
		return
	}
	reply(w, 200, v)
}
func need(s Scope, p string) error {
	if !s.Perm[p] {
		return denied()
	}
	return nil
}
func dispatch(c context.Context, x pgx.Tx, s Scope, m, op string, b Input) (any, error) {
	t, h, u := s.Tenant, s.Hotel, s.User.ID
	key := m + ":" + op
	req := map[string]string{"GET:dashboard": "dashboard.view", "GET:rooms": "rooms.view", "GET:room-types": "rooms.view", "POST:room-types": "rooms.manage", "POST:rooms": "rooms.manage", "POST:room-ready": "rooms.manage", "GET:guests": "guests.view", "POST:guests": "guests.create", "GET:reservations": "reservations.view", "POST:reservations": "reservations.create", "POST:cancel": "reservations.cancel", "POST:no-show": "reservations.cancel", "POST:check-in": "stays.check_in", "POST:check-out": "stays.check_out", "GET:folios": "folios.view", "GET:folio-entries": "folios.view", "POST:charge": "folios.charge", "POST:payment": "payments.collect", "POST:reverse": "folios.reverse", "GET:housekeeping": "housekeeping.view", "POST:housekeeping": "housekeeping.manage", "GET:night-audit": "audit.close", "POST:night-audit": "audit.close", "GET:settings": "admin.manage", "POST:menu": "admin.manage", "POST:module": "admin.manage", "POST:role": "admin.manage", "POST:member": "admin.manage", "POST:assignment": "admin.manage", "POST:revoke": "admin.manage", "POST:hotel": "admin.manage", "GET:audit": "audit.view"}
	if key != "GET:context" {
		p, ok := req[key]
		if !ok {
			return nil, problem{404, "Unknown operation."}
		}
		if e := need(s, p); e != nil {
			return nil, e
		}
	}
	switch key {
	case "GET:context":
		nav, e := list(c, x, `SELECT m.code,m.parent_code,m.permission_code,m.module_code,coalesce(tm.title,m.title) title,m.route,m.icon,coalesce(tm.sort_order,m.sort_order) sort_order,coalesce(tm.visible,true) visible FROM menus m JOIN tenant_modules a ON a.module_code=m.module_code AND a.tenant_id=$1 JOIN modules md ON md.code=m.module_code LEFT JOIN tenant_menus tm ON tm.tenant_id=a.tenant_id AND tm.menu_code=m.code WHERE a.enabled AND md.ready ORDER BY 8,m.code`, t)
		if e != nil {
			return nil, e
		}
		var ms []map[string]any
		_ = json.Unmarshal(nav, &ms)
		allowed := map[string]bool{}
		for _, m := range ms {
			p, _ := m["permission_code"].(string)
			if m["visible"] == true && (p == "" || s.Perm[p]) {
				allowed[m["code"].(string)] = true
			}
		}
		filtered := []map[string]any{}
		for _, m := range ms {
			if !allowed[m["code"].(string)] {
				continue
			}
			parent, _ := m["parent_code"].(string)
			if parent != "" && !allowed[parent] {
				continue
			}
			filtered = append(filtered, m)
		}
		info, e := obj(c, x, `SELECT h.name hotel,h.business_date,t.name tenant,t.currency,EXISTS(SELECT 1 FROM tenant_modules tm WHERE tm.tenant_id=h.tenant_id AND tm.module_code='HOUSEKEEPING' AND tm.enabled) housekeeping_enabled FROM hotels h JOIN tenants t ON t.id=h.tenant_id WHERE h.tenant_id=$1 AND h.id=$2`, t, h)
		return map[string]any{"menus": filtered, "permissions": s.Perm, "info": info}, e
	case "GET:dashboard":
		return obj(c, x, `SELECT (SELECT count(*) FROM rooms WHERE tenant_id=$1 AND hotel_id=$2 AND active) rooms,(SELECT count(*) FROM reservations WHERE tenant_id=$1 AND hotel_id=$2 AND status='CHECKED_IN') occupied,(SELECT count(*) FROM rooms WHERE tenant_id=$1 AND hotel_id=$2 AND active AND housekeeping='CLEAN' AND NOT EXISTS(SELECT 1 FROM reservations r WHERE r.room_id=rooms.id AND (r.status='CHECKED_IN' OR (r.status='CONFIRMED' AND r.arrival<=h.business_date AND r.departure>h.business_date)))) clean,(SELECT count(*) FROM reservations WHERE tenant_id=$1 AND hotel_id=$2 AND status='CONFIRMED' AND arrival<=h.business_date) arrivals,(SELECT count(*) FROM reservations WHERE tenant_id=$1 AND hotel_id=$2 AND status='CHECKED_IN' AND departure<=h.business_date) departures,(SELECT coalesce(sum(amount),0) FROM folio_entries WHERE tenant_id=$1 AND hotel_id=$2 AND business_date=h.business_date AND kind='CHARGE') revenue,(SELECT coalesce(sum(amount),0) FROM folio_entries WHERE tenant_id=$1 AND hotel_id=$2 AND business_date=h.business_date AND kind='PAYMENT') collections FROM hotels h WHERE h.tenant_id=$1 AND h.id=$2`, t, h)
	case "GET:rooms":
		return list(c, x, `SELECT r.id,r.number,r.floor,r.housekeeping,r.active,rt.name type,rt.rate,CASE WHEN EXISTS(SELECT 1 FROM reservations b WHERE b.room_id=r.id AND b.status='CHECKED_IN') THEN 'OCCUPIED' WHEN EXISTS(SELECT 1 FROM reservations b JOIN hotels hh ON hh.id=b.hotel_id WHERE b.room_id=r.id AND b.status='CONFIRMED' AND b.arrival<=hh.business_date AND b.departure>hh.business_date) THEN 'RESERVED' ELSE 'VACANT' END occupancy FROM rooms r JOIN room_types rt ON rt.id=r.type_id WHERE r.tenant_id=$1 AND r.hotel_id=$2 ORDER BY r.number`, t, h)
	case "GET:room-types":
		return list(c, x, `SELECT id,name,rate,capacity FROM room_types WHERE tenant_id=$1 AND hotel_id=$2 ORDER BY name`, t, h)
	case "POST:room-types":
		if b.S("name") == "" {
			return nil, bad("Name is required.")
		}
		return exec(c, x, `INSERT INTO room_types(tenant_id,hotel_id,name,rate,capacity) VALUES($1,$2,$3,$4::numeric,$5::int)`, t, h, b.S("name"), b.N("rate"), b.N("capacity"))
	case "POST:rooms":
		if b.S("number") == "" {
			return nil, bad("Room number is required.")
		}
		return exec(c, x, `INSERT INTO rooms(tenant_id,hotel_id,type_id,number,floor) VALUES($1,$2,$3,$4,$5)`, t, h, b.S("type_id"), b.S("number"), b.S("floor"))
	case "GET:guests":
		return list(c, x, `SELECT id,name,phone,email,nationality FROM guests WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 500`, t)
	case "POST:guests":
		if b.S("name") == "" {
			return nil, bad("Guest name required.")
		}
		return exec(c, x, `INSERT INTO guests(tenant_id,name,phone,email,nationality) VALUES($1,$2,$3,$4,$5)`, t, b.S("name"), b.S("phone"), b.S("email"), b.S("nationality"))
	case "GET:reservations":
		return list(c, x, `SELECT b.id,b.reference,b.arrival,b.departure,b.nightly_rate,b.status,g.name guest,r.number room,f.id folio_id FROM reservations b JOIN guests g ON g.id=b.guest_id JOIN rooms r ON r.id=b.room_id LEFT JOIN folios f ON f.reservation_id=b.id WHERE b.tenant_id=$1 AND b.hotel_id=$2 ORDER BY b.arrival DESC,b.created_at DESC LIMIT 500`, t, h)
	case "POST:reservations":
		if e := lockHotel(c, x, t, h); e != nil {
			return nil, e
		}
		var id string
		e := x.QueryRow(c, `INSERT INTO reservations(tenant_id,hotel_id,room_id,guest_id,arrival,departure,nightly_rate) SELECT $1,$2,r.id,$4,$5::date,$6::date,rt.rate FROM rooms r JOIN room_types rt ON rt.id=r.type_id JOIN hotels h ON h.id=r.hotel_id WHERE r.tenant_id=$1 AND r.hotel_id=$2 AND r.id=$3 AND r.active AND $5::date>=h.business_date RETURNING id::text`, t, h, b.S("room_id"), b.S("guest_id"), b.S("arrival"), b.S("departure")).Scan(&id)
		if e != nil {
			return nil, e
		}
		return exec(c, x, `INSERT INTO folios(tenant_id,hotel_id,reservation_id) VALUES($1,$2,$3)`, t, h, id)
	case "POST:cancel", "POST:no-show":
		if e := lockHotel(c, x, t, h); e != nil {
			return nil, e
		}
		status := "CANCELLED"
		if op == "no-show" {
			status = "NO_SHOW"
		}
		v, e := exec(c, x, `UPDATE reservations b SET status=$4 WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND b.id=$3 AND b.status='CONFIRMED' AND (SELECT coalesce(sum(CASE WHEN e.kind='CHARGE' THEN e.amount ELSE -e.amount END),0) FROM folios f JOIN folio_entries e ON e.folio_id=f.id WHERE f.reservation_id=b.id)=0 AND ($4='CANCELLED' OR b.arrival<=(SELECT business_date FROM hotels WHERE id=$2))`, t, h, b.S("id"), status)
		if e != nil {
			return nil, e
		}
		_, e = x.Exec(c, `UPDATE folios SET closed=true WHERE tenant_id=$1 AND hotel_id=$2 AND reservation_id=$3`, t, h, b.S("id"))
		return v, e
	case "POST:check-in":
		if e := lockHotel(c, x, t, h); e != nil {
			return nil, e
		}
		var id string
		e := x.QueryRow(c, `UPDATE reservations b SET status='CHECKED_IN' FROM rooms r,hotels h WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND b.id=$3 AND b.status='CONFIRMED' AND r.id=b.room_id AND r.active AND r.housekeeping='CLEAN' AND h.id=b.hotel_id AND b.arrival=h.business_date RETURNING b.id::text`, t, h, b.S("id")).Scan(&id)
		if e != nil {
			return nil, e
		}
		return postNight(c, x, t, h, u, id)
	case "POST:check-out":
		if e := lockHotel(c, x, t, h); e != nil {
			return nil, e
		}
		var settled bool
		var room string
		e := x.QueryRow(c, `SELECT coalesce(sum(CASE WHEN e.kind='CHARGE' THEN e.amount ELSE -e.amount END),0)=0,b.room_id::text FROM reservations b JOIN folios f ON f.reservation_id=b.id LEFT JOIN folio_entries e ON e.folio_id=f.id WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND b.id=$3 AND b.status='CHECKED_IN' GROUP BY b.room_id`, t, h, b.S("id")).Scan(&settled, &room)
		if e != nil {
			return nil, e
		}
		if !settled {
			return nil, conflict("Settle the guest folio before checkout.")
		}
		_, e = x.Exec(c, `UPDATE reservations SET status='CHECKED_OUT' WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3`, t, h, b.S("id"))
		if e != nil {
			return nil, e
		}
		_, e = x.Exec(c, `UPDATE folios SET closed=true WHERE tenant_id=$1 AND hotel_id=$2 AND reservation_id=$3`, t, h, b.S("id"))
		if e != nil {
			return nil, e
		}
		_, e = x.Exec(c, `UPDATE rooms SET housekeeping='DIRTY' WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3`, t, h, room)
		if e != nil {
			return nil, e
		}
		_, e = x.Exec(c, `INSERT INTO housekeeping_tasks(tenant_id,hotel_id,room_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, t, h, room)
		return map[string]bool{"ok": true}, e
	case "GET:folios":
		return list(c, x, `SELECT f.id,b.reference,g.name guest,r.number room,b.status,f.closed,coalesce(sum(e.amount) FILTER(WHERE e.kind='CHARGE'),0) charges,coalesce(sum(e.amount) FILTER(WHERE e.kind='PAYMENT'),0) paid,coalesce(sum(CASE WHEN e.kind='CHARGE' THEN e.amount ELSE -e.amount END),0) balance FROM folios f JOIN reservations b ON b.id=f.reservation_id JOIN guests g ON g.id=b.guest_id JOIN rooms r ON r.id=b.room_id LEFT JOIN folio_entries e ON e.folio_id=f.id WHERE f.tenant_id=$1 AND f.hotel_id=$2 GROUP BY f.id,b.reference,g.name,r.number,b.status ORDER BY f.closed,b.reference LIMIT 500`, t, h)
	case "GET:folio-entries":
		return list(c, x, `SELECT id,folio_id,kind,category,description,amount,business_date,reference,reversal_of,EXISTS(SELECT 1 FROM folio_entries z WHERE z.reversal_of=folio_entries.id) reversed FROM folio_entries WHERE tenant_id=$1 AND hotel_id=$2 ORDER BY created_at DESC LIMIT 2000`, t, h)
	case "POST:charge", "POST:payment":
		if e := lockHotel(c, x, t, h); e != nil {
			return nil, e
		}
		kind := "CHARGE"
		if op == "payment" {
			kind = "PAYMENT"
		}
		if b.S("reference") == "" || (strings.HasPrefix(b.S("reference"), "NIGHT-") || strings.HasPrefix(b.S("reference"), "REV-")) || b.S("description") == "" {
			return nil, bad("Description and unique non-reserved reference required.")
		}
		if kind == "PAYMENT" && b.S("category") != "CASH" && b.S("category") != "BANK" && b.S("category") != "MOBILE_MANUAL" {
			return nil, bad("Select a supported manual payment method.")
		}
		return exec(c, x, `INSERT INTO folio_entries(tenant_id,hotel_id,folio_id,kind,category,description,amount,business_date,reference,created_by) SELECT $1,$2,f.id,$4,$5,$6,$7::numeric,h.business_date,$8,$9 FROM folios f JOIN hotels h ON h.id=f.hotel_id JOIN reservations b ON b.id=f.reservation_id WHERE f.tenant_id=$1 AND f.hotel_id=$2 AND f.id=$3 AND NOT f.closed AND (b.status='CHECKED_IN' OR ($4='PAYMENT' AND b.status='CONFIRMED'))`, t, h, b.S("id"), kind, b.S("category"), b.S("description"), b.N("amount"), b.S("reference"), u)
	case "POST:reverse":
		if e := lockHotel(c, x, t, h); e != nil {
			return nil, e
		}
		if b.S("description") == "" {
			return nil, bad("Reason is required.")
		}
		return exec(c, x, `INSERT INTO folio_entries(tenant_id,hotel_id,folio_id,kind,category,description,amount,business_date,reference,created_by,reversal_of) SELECT e.tenant_id,e.hotel_id,e.folio_id,e.kind,e.category,$4,-e.amount,h.business_date,'REV-'||e.id::text,$5,e.id FROM folio_entries e JOIN folios f ON f.id=e.folio_id JOIN hotels h ON h.id=e.hotel_id WHERE e.tenant_id=$1 AND e.hotel_id=$2 AND e.id=$3 AND e.reversal_of IS NULL AND NOT f.closed AND e.category<>'ROOM'`, t, h, b.S("id"), b.S("description"), u)
	case "POST:room-ready":
		if e := lockHotel(c, x, t, h); e != nil {
			return nil, e
		}
		v, e := exec(c, x, `UPDATE rooms SET housekeeping='CLEAN' WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3 AND housekeeping='DIRTY' AND NOT EXISTS(SELECT 1 FROM tenant_modules tm WHERE tm.tenant_id=$1 AND tm.module_code='HOUSEKEEPING' AND tm.enabled)`, t, h, b.S("id"))
		if e != nil {
			return nil, e
		}
		_, e = x.Exec(c, `UPDATE housekeeping_tasks SET status='DONE' WHERE tenant_id=$1 AND hotel_id=$2 AND room_id=$3 AND status<>'DONE'`, t, h, b.S("id"))
		return v, e
	case "GET:housekeeping":
		return list(c, x, `SELECT k.id,r.number room,r.floor,k.status,k.created_at FROM housekeeping_tasks k JOIN rooms r ON r.id=k.room_id WHERE k.tenant_id=$1 AND k.hotel_id=$2 ORDER BY k.status='DONE',k.created_at DESC LIMIT 500`, t, h)
	case "POST:housekeeping":
		if e := lockHotel(c, x, t, h); e != nil {
			return nil, e
		}
		var room string
		status := b.S("status")
		e := x.QueryRow(c, `UPDATE housekeeping_tasks SET status=$4 WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3 AND ((status='PENDING' AND $4='IN_PROGRESS') OR (status='IN_PROGRESS' AND $4='DONE')) RETURNING room_id::text`, t, h, b.S("id"), status).Scan(&room)
		if e != nil {
			return nil, e
		}
		if status == "DONE" {
			return exec(c, x, `UPDATE rooms SET housekeeping='CLEAN' WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3`, t, h, room)
		}
		return map[string]bool{"ok": true}, nil
	case "GET:night-audit":
		return list(c, x, `SELECT business_date,closed_at FROM night_audits WHERE tenant_id=$1 AND hotel_id=$2 ORDER BY business_date DESC LIMIT 100`, t, h)
	case "POST:night-audit":
		if e := lockHotel(c, x, t, h); e != nil {
			return nil, e
		}
		var date string
		var blockers int
		e := x.QueryRow(c, `SELECT h.business_date::text,(SELECT count(*) FROM reservations b WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND ((b.status='CONFIRMED' AND b.arrival<=h.business_date) OR (b.status='CHECKED_IN' AND b.departure<=h.business_date))) FROM hotels h WHERE h.tenant_id=$1 AND h.id=$2`, t, h).Scan(&date, &blockers)
		if e != nil {
			return nil, e
		}
		if b.S("date") != date {
			return nil, conflict("Business date changed. Refresh before closing.")
		}
		if blockers > 0 {
			return nil, conflict("Resolve today's arrivals and departures before closing.")
		}
		if _, e = postNight(c, x, t, h, u, ""); e != nil {
			return nil, e
		}
		_, e = x.Exec(c, `INSERT INTO night_audits(tenant_id,hotel_id,business_date,closed_by) VALUES($1,$2,$3::date,$4)`, t, h, date, u)
		if e != nil {
			return nil, e
		}
		return exec(c, x, `UPDATE hotels SET business_date=business_date+1 WHERE tenant_id=$1 AND id=$2`, t, h)
	case "GET:audit":
		return list(c, x, `SELECT a.id,u.name actor,a.action,a.target,a.created_at FROM audit_logs a JOIN users u ON u.id=a.user_id WHERE a.tenant_id=$1 ORDER BY a.id DESC LIMIT 500`, t)
	default:
		return admin(c, x, s, key, b)
	}
}
func lockHotel(c context.Context, x pgx.Tx, t, h string) error {
	var id string
	return x.QueryRow(c, `SELECT id::text FROM hotels WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, t, h).Scan(&id)
}
func postNight(c context.Context, x pgx.Tx, t, h, u, id string) (any, error) {
	_, e := x.Exec(c, `INSERT INTO folio_entries(tenant_id,hotel_id,folio_id,kind,category,description,amount,business_date,reference,created_by) SELECT b.tenant_id,b.hotel_id,f.id,'CHARGE','ROOM','Accommodation',b.nightly_rate,h.business_date,'NIGHT-'||b.id::text||'-'||h.business_date::text,$3 FROM reservations b JOIN folios f ON f.reservation_id=b.id JOIN hotels h ON h.id=b.hotel_id WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND b.status='CHECKED_IN' AND b.arrival<=h.business_date AND b.departure>h.business_date AND b.nightly_rate>0 AND ($4='' OR b.id::text=$4) ON CONFLICT(tenant_id,hotel_id,reference) DO NOTHING`, t, h, u, id)
	return map[string]bool{"ok": true}, e
}
func admin(c context.Context, x pgx.Tx, s Scope, key string, b Input) (any, error) {
	t := s.Tenant
	switch key {
	case "GET:settings":
		queries := map[string]string{"modules": `SELECT m.code,m.title,m.core,m.ready,coalesce(tm.enabled,false) enabled FROM modules m LEFT JOIN tenant_modules tm ON tm.module_code=m.code AND tm.tenant_id=$1 ORDER BY m.core DESC,m.title`, "menus": `SELECT m.code,m.parent_code,m.route,coalesce(tm.title,m.title) title,coalesce(tm.sort_order,m.sort_order) sort_order,coalesce(tm.visible,true) visible FROM menus m LEFT JOIN tenant_menus tm ON tm.menu_code=m.code AND tm.tenant_id=$1 ORDER BY m.parent_code NULLS FIRST,4`, "roles": `SELECT r.id,r.title,r.system_role,coalesce(jsonb_agg(rp.permission_code) FILTER(WHERE rp.permission_code IS NOT NULL),'[]') permissions FROM roles r LEFT JOIN role_permissions rp ON rp.role_id=r.id AND rp.tenant_id=r.tenant_id WHERE r.tenant_id=$1 GROUP BY r.id ORDER BY r.title`, "members": `SELECT u.id,u.name,u.email FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.tenant_id=$1 AND m.active ORDER BY u.name`, "assignments": `SELECT a.id,a.user_id,a.role_id,a.hotel_id,u.name member,r.title role,coalesce(h.name,'All hotels') hotel FROM assignments a JOIN users u ON u.id=a.user_id JOIN roles r ON r.id=a.role_id LEFT JOIN hotels h ON h.id=a.hotel_id WHERE a.tenant_id=$1 ORDER BY u.name,r.title`, "hotels": `SELECT id,code,name,active,business_date FROM hotels WHERE tenant_id=$1 ORDER BY name`}
		out := map[string]any{}
		for k, q := range queries {
			v, e := list(c, x, q, t)
			if e != nil {
				return nil, e
			}
			out[k] = v
		}
		v, e := list(c, x, `SELECT code,title,module_code FROM permissions ORDER BY module_code,title`)
		out["permissions"] = v
		return out, e
	case "POST:menu":
		if b.S("title") == "" {
			return nil, bad("Menu title required.")
		}
		if b.S("code") == "ADMIN" && !b.B("visible") {
			return nil, bad("Administration navigation cannot be hidden.")
		}
		return exec(c, x, `INSERT INTO tenant_menus(tenant_id,menu_code,title,sort_order,visible) VALUES($1,$2,$3,$4::int,$5) ON CONFLICT(tenant_id,menu_code) DO UPDATE SET title=excluded.title,sort_order=excluded.sort_order,visible=excluded.visible`, t, b.S("code"), b.S("title"), b.N("sort_order"), b.B("visible"))
	case "POST:module":
		return exec(c, x, `INSERT INTO tenant_modules(tenant_id,module_code,enabled) SELECT $1,code,$3 FROM modules WHERE code=$2 AND ready AND NOT core ON CONFLICT(tenant_id,module_code) DO UPDATE SET enabled=excluded.enabled`, t, b.S("code"), b.B("enabled"))
	case "POST:role":
		if b.S("title") == "" || len(b.A("permissions")) == 0 {
			return nil, bad("Title and permissions required.")
		}
		id := b.S("id")
		var e error
		if id == "" {
			e = x.QueryRow(c, `INSERT INTO roles(tenant_id,title) VALUES($1,$2) RETURNING id::text`, t, b.S("title")).Scan(&id)
		} else {
			e = x.QueryRow(c, `UPDATE roles SET title=$3 WHERE tenant_id=$1 AND id=$2 AND NOT system_role RETURNING id::text`, t, id, b.S("title")).Scan(&id)
			if e == nil {
				_, e = x.Exec(c, `DELETE FROM role_permissions WHERE tenant_id=$1 AND role_id=$2`, t, id)
			}
		}
		if e != nil {
			return nil, e
		}
		for _, p := range b.A("permissions") {
			if _, e = x.Exec(c, `INSERT INTO role_permissions VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, t, id, p); e != nil {
				return nil, e
			}
		}
		return map[string]string{"id": id}, nil
	case "POST:member":
		if e := validateUser(b); e != nil {
			return nil, e
		}
		var id string
		e := x.QueryRow(c, `INSERT INTO users(email,name,password_hash) VALUES($1,$2,crypt($3,gen_salt('bf',12))) RETURNING id::text`, strings.ToLower(b.S("email")), b.S("name"), b.S("password")).Scan(&id)
		if e != nil {
			return nil, e
		}
		return exec(c, x, `INSERT INTO memberships(tenant_id,user_id) VALUES($1,$2)`, t, id)
	case "POST:assignment":
		return exec(c, x, `INSERT INTO assignments(tenant_id,user_id,role_id,hotel_id) VALUES($1,$2,$3,nullif($4,'')::uuid)`, t, b.S("user_id"), b.S("role_id"), b.S("hotel_id"))
	case "POST:revoke":
		return exec(c, x, `DELETE FROM assignments a USING roles r WHERE a.tenant_id=$1 AND a.id=$2 AND r.id=a.role_id AND NOT r.system_role`, t, b.S("id"))
	case "POST:hotel":
		if b.S("name") == "" || b.S("code") == "" {
			return nil, bad("Hotel name and code required.")
		}
		return exec(c, x, `INSERT INTO hotels(tenant_id,code,name,business_date) SELECT id,$2,$3,(now() AT TIME ZONE timezone)::date FROM tenants WHERE id=$1`, t, strings.ToUpper(b.S("code")), b.S("name"))
	default:
		return nil, problem{404, "Unknown operation."}
	}
}
func validateUser(b Input) error {
	if b.S("name") == "" || !strings.Contains(b.S("email"), "@") || len(b.S("password")) < 12 || len(b.S("password")) > 72 {
		return bad("Name, valid email and password of 12–72 bytes required.")
	}
	return nil
}
func (a *App) platform(w http.ResponseWriter, r *http.Request) {
	u, e := a.identity(r)
	if e != nil {
		fail(w, e)
		return
	}
	if !u.Platform {
		fail(w, denied())
		return
	}
	b, e := body(w, r)
	if e != nil {
		fail(w, e)
		return
	}
	c := r.Context()
	x, e := a.db.Begin(c)
	if e != nil {
		fail(w, e)
		return
	}
	defer x.Rollback(c)
	var v any
	switch r.Method + ":" + r.PathValue("op") {
	case "GET:tenants":
		v, e = list(c, x, `SELECT id,code,name,active,currency,created_at FROM tenants ORDER BY created_at DESC`)
	case "POST:tenants":
		if e = validateUser(b); e != nil {
			break
		}
		if b.S("tenant_name") == "" || b.S("code") == "" || b.S("hotel_name") == "" {
			e = bad("Tenant name, code and first hotel name required.")
			break
		}
		var t, id, role string
		e = x.QueryRow(c, `INSERT INTO tenants(code,name) VALUES($1,$2) RETURNING id::text`, strings.ToUpper(b.S("code")), b.S("tenant_name")).Scan(&t)
		if e != nil {
			break
		}
		if e = setTenant(c, x, t); e != nil {
			break
		}
		e = x.QueryRow(c, `INSERT INTO users(email,name,password_hash) VALUES($1,$2,crypt($3,gen_salt('bf',12))) RETURNING id::text`, strings.ToLower(b.S("email")), b.S("name"), b.S("password")).Scan(&id)
		if e != nil {
			break
		}
		_, e = x.Exec(c, `INSERT INTO memberships(tenant_id,user_id) VALUES($1,$2)`, t, id)
		if e != nil {
			break
		}
		_, e = x.Exec(c, `INSERT INTO hotels(tenant_id,code,name,business_date) SELECT id,'MAIN',$2,(now() AT TIME ZONE timezone)::date FROM tenants WHERE id=$1`, t, b.S("hotel_name"))
		if e != nil {
			break
		}
		_, e = x.Exec(c, `INSERT INTO tenant_modules SELECT $1,code,core OR code='HOUSEKEEPING' FROM modules`, t)
		if e != nil {
			break
		}
		e = x.QueryRow(c, `INSERT INTO roles(tenant_id,title,system_role) VALUES($1,'Owner',true) RETURNING id::text`, t).Scan(&role)
		if e != nil {
			break
		}
		_, e = x.Exec(c, `INSERT INTO role_permissions SELECT $1,$2,code FROM permissions`, t, role)
		if e != nil {
			break
		}
		v, e = exec(c, x, `INSERT INTO assignments(tenant_id,user_id,role_id) VALUES($1,$2,$3)`, t, id, role)
		if e == nil {
			_, e = x.Exec(c, `INSERT INTO audit_logs(tenant_id,user_id,action,target) VALUES($1,$2,'tenant.create',$1::uuid::text)`, t, u.ID)
		}
	case "POST:status":
		v, e = exec(c, x, `UPDATE tenants SET active=$2 WHERE id=$1`, b.S("id"), b.B("active"))
		if e == nil {
			e = setTenant(c, x, b.S("id"))
		}
		if e == nil {
			_, e = x.Exec(c, `INSERT INTO audit_logs(tenant_id,user_id,action,target) VALUES($1,$2,'tenant.status',$1::uuid::text)`, b.S("id"), u.ID)
		}
	default:
		e = problem{404, "Unknown platform operation."}
	}
	if e == nil {
		e = x.Commit(c)
	}
	if e != nil {
		fail(w, e)
		return
	}
	reply(w, 200, v)
}
func (a *App) logout(w http.ResponseWriter, r *http.Request) {
	t := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	_, e := a.db.Exec(r.Context(), `DELETE FROM sessions WHERE token_hash=$1`, tokenHash(t))
	if e != nil {
		fail(w, e)
		return
	}
	reply(w, 200, map[string]bool{"ok": true})
}
func main() {
	ctx := context.Background()
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		log.Fatal("DATABASE_URL required")
	}
	db, e := pgxpool.New(ctx, dsn)
	if e != nil {
		log.Fatal(e)
	}
	defer db.Close()
	for i := 0; i < 30; i++ {
		e = db.Ping(ctx)
		if e == nil {
			break
		}
		time.Sleep(time.Second)
	}
	if e != nil {
		log.Fatal(e)
	}
	a := &App{db}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		if e := db.Ping(r.Context()); e != nil {
			reply(w, 503, map[string]string{"status": "unavailable"})
			return
		}
		reply(w, 200, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("POST /api/login", a.login)
	mux.HandleFunc("POST /api/logout", a.logout)
	mux.HandleFunc("GET /api/workspaces", a.workspaces)
	mux.HandleFunc("GET /api/platform/{op}", a.platform)
	mux.HandleFunc("POST /api/platform/{op}", a.platform)
	mux.HandleFunc("GET /api/hms/{op}", a.tenant)
	mux.HandleFunc("POST /api/hms/{op}", a.tenant)
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		mux.ServeHTTP(w, r)
	})
	server := &http.Server{Addr: ":8080", Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 1 << 20}
	fmt.Println("HMS API listening on :8080")
	log.Fatal(server.ListenAndServe())
}
