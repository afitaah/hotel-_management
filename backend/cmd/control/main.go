// Local-only administration plane, served independently of the hotel APIs.
package main

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/mail"
	"os"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
	"golang.org/x/text/currency"
	"golang.org/x/text/language"
	"golang.org/x/text/language/display"
	"hms.local/backend/internal/auth"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

//go:embed index.html portal.css portal.js
var assets embed.FS

type country struct{ Code, Name, Currency string }

var regions = map[string]country{}
var units = map[string]bool{}
var options []country

func init() {
	for _, r := range language.Supported.Regions() {
		if !r.IsCountry() || r.IsPrivateUse() || r.Canonicalize() != r || len(r.String()) != 2 {
			continue
		}
		item := country{Code: r.String(), Name: display.English.Regions().Name(r)}
		if u, ok := currency.FromRegion(r); ok {
			digits, _ := currency.Standard.Rounding(u)
			if digits <= 2 && u.String() != "XXX" {
				item.Currency = u.String()
				units[item.Currency] = true
			}
		}
		regions[item.Code] = item
		options = append(options, item)
	}
	sort.Slice(options, func(i, j int) bool { return options[i].Name < options[j].Name })
}

type portal struct {
	db       *pgxpool.Pool
	address  string
	mu       sync.Mutex
	window   time.Time
	attempts int
}

func main() {
	addr := "127.0.0.1:8090"
	if v := os.Getenv("HMS_CONTROL_PORT"); v != "" {
		addr = "127.0.0.1:" + v
	}
	dsn := os.Getenv("HMS_CONTROL_URL")
	if dsn == "" {
		log.Fatal("Missing HMS_CONTROL_URL")
	}
	db, err := database.Connect(context.Background(), dsn)
	if err != nil {
		log.Fatal("Cannot connect to control database")
	}
	defer db.Close()
	var safe bool
	if err = db.QueryRow(context.Background(), "SELECT current_user='hms_control' AND has_schema_privilege(current_user,'control','USAGE')").Scan(&safe); err != nil || !safe {
		log.Fatal("Restricted control login required")
	}
	server := http.Server{Addr: addr, Handler: &portal{db: db, address: addr}, ReadTimeout: 10 * time.Second, WriteTimeout: 20 * time.Second, IdleTimeout: 60 * time.Second}
	log.Fatal(server.ListenAndServe())
}
func (p *portal) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	if r.Host != p.address || (r.Header.Get("Origin") != "" && r.Header.Get("Origin") != "http://"+p.address) {
		httpx.Fail(w, httpx.Denied())
		return
	}
	if r.Method == "GET" {
		http.FileServer(http.FS(assets)).ServeHTTP(w, r)
		return
	}
	if r.Method != "POST" || !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") {
		httpx.Fail(w, httpx.Denied())
		return
	}
	b, e := request.Body(w, r)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	ctx := r.Context()
	var result any = map[string]bool{"ok": true}
	e = pgx.BeginFunc(ctx, p.db, func(tx pgx.Tx) error {
		var uid string
		unauthorized := httpx.Problem{Code: 401, Message: "Sign in with your Super Admin account."}
		if r.URL.Path == "/login" {
			p.mu.Lock()
			if time.Since(p.window) > time.Minute {
				p.window = time.Now()
				p.attempts = 0
			}
			p.attempts++
			count := p.attempts
			p.mu.Unlock()
			if count > 10 {
				return httpx.Problem{Code: 429, Message: "Wait a minute before signing in again."}
			}
			if len(b.S("password")) > 72 {
				return unauthorized
			}
			err := tx.QueryRow(ctx, "SELECT id::text FROM control.operators WHERE email=$1 AND active AND password_hash=public.crypt($2,password_hash)", strings.ToLower(b.S("email")), b.S("password")).Scan(&uid)
			if errors.Is(err, pgx.ErrNoRows) {
				return unauthorized
			}
			if err != nil {
				return err
			}
			token, err := auth.NewToken()
			if err != nil {
				return err
			}
			if _, err = tx.Exec(ctx, "DELETE FROM control.sessions WHERE expires_at<=now()"); err != nil {
				return err
			}
			_, err = tx.Exec(ctx, "INSERT INTO control.sessions(token_hash,operator_id) VALUES($1,$2)", auth.TokenHash(token), uid)
			result = map[string]string{"token": token}
			return err
		}
		token := auth.TokenHash(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "))
		err := tx.QueryRow(ctx, "SELECT o.id::text FROM control.sessions s JOIN control.operators o ON s.operator_id=o.id WHERE token_hash=$1 AND expires_at>now() AND o.active", token).Scan(&uid)
		if errors.Is(err, pgx.ErrNoRows) {
			return unauthorized
		}
		if err != nil {
			return err
		}
		code := b.S("country")
		detail := ""
		switch r.URL.Path {
		case "/logout":
			_, err = tx.Exec(ctx, "DELETE FROM control.sessions WHERE token_hash=$1", token)
			return err
		case "/overview":
			sites, err := database.List(ctx, tx, `SELECT country,currency,timezone,revision,web_port,control.admins(country) admins FROM control.platforms ORDER BY country`)
			if err != nil {
				return err
			}
			events, err := database.List(ctx, tx, `SELECT recorded_at,email,action,country,detail FROM control.events JOIN control.operators ON operator_id=operators.id ORDER BY events.id DESC LIMIT 30`)
			if err != nil {
				return err
			}
			var zones []string
			err = tx.QueryRow(ctx, "SELECT ARRAY(SELECT name FROM pg_timezone_names WHERE name='UTC' OR name ~ '^(Africa|Asia|Europe|America|Atlantic|Pacific|Australia|Indian|Antarctica)/' ORDER BY name)").Scan(&zones)
			result = map[string]any{"sites": sites, "events": events, "countries": options, "currencies": units, "zones": zones}
			return err
		case "/create", "/currency":
			cur := b.S("currency")
			if regions[code].Code == "" || !units[cur] {
				return httpx.Bad("Select a country and a supported currency.")
			}
			if r.URL.Path == "/create" {
				zone := b.S("timezone")
				if !strings.Contains(zone, "/") && zone != "UTC" {
					return httpx.Bad("Choose a time zone.")
				}
				var tag pgconn.CommandTag
				tag, err = tx.Exec(ctx, "INSERT INTO control.platforms(country,currency,timezone) SELECT $1,$2,name FROM pg_timezone_names WHERE name=$3", code, cur, zone)
				if err == nil && tag.RowsAffected() != 1 {
					return httpx.Bad("Choose a valid time zone.")
				}
				detail = cur + " / " + zone
			} else {
				if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(7241, hashtext($1))", code); err != nil {
					return err
				}
				old := b.S("previous")
				if !b.B("confirm") || old == cur {
					return httpx.Bad("Review and confirm the new default.")
				}
				var tag pgconn.CommandTag
				tag, err = tx.Exec(ctx, "UPDATE control.platforms SET currency=$2,revision=revision+1 WHERE country=$1 AND revision=$3::text::int AND currency=$4", code, cur, b.N("revision"), old)
				if err == nil && tag.RowsAffected() != 1 {
					return httpx.Conflict("Default changed. Refresh and review again.")
				}
				detail = old + " to " + cur
			}
		case "/admin":
			email := strings.ToLower(b.S("email"))
			parsed, bad := mail.ParseAddress(email)
			if bad != nil || parsed.Address != email || len(b.S("name")) > 100 || len(email) > 254 || auth.ValidateUser(b) != nil {
				return httpx.Bad("Enter a name, email and temporary password with at least 8 characters (maximum 72 bytes).")
			}
			hash, errHash := bcrypt.GenerateFromPassword([]byte(b.S("password")), 12)
			if errHash != nil {
				return errHash
			}
			_, err = tx.Exec(ctx, "SELECT control.add_admin($1,$2,$3,$4)", code, b.S("name"), email, string(hash))
			detail = email
		case "/status":
			if !b.B("confirm") || (b.N("active") != "true" && b.N("active") != "false") {
				return httpx.Bad("Confirm the access change.")
			}
			var email string
			err = tx.QueryRow(ctx, "SELECT control.admin_status($1,$2,$3)", code, b.S("id"), b.B("active")).Scan(&email)
			detail = fmt.Sprintf("%s / active %t", email, b.B("active"))
		default:
			return httpx.Denied()
		}
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, "INSERT INTO control.events(operator_id,action,country,detail) VALUES($1,$2,$3,$4)", uid, strings.TrimPrefix(r.URL.Path, "/"), code, detail)
		return err
	})
	if e != nil {
		var pg *pgconn.PgError
		if errors.As(e, &pg) {
			switch pg.Code {
			case "23505":
				if r.URL.Path == "/admin" {
					e = httpx.Conflict("This email is already in use. Enter a different login email.")
				} else {
					e = httpx.Conflict("This platform already exists.")
				}
			case "P0002":
				e = httpx.Conflict("Check the platform and keep at least one active administrator.")
			default:
				log.Print("Control database error ", pg.Code)
				e = httpx.Bad("Cannot complete this change. Check the values and try again.")
			}
		}
		httpx.Fail(w, e)
		return
	}
	httpx.Reply(w, 200, result)
}
