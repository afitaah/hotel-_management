package expenses

import (
	"bytes"
	"context"
	"encoding/base64"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

var defaults = []string{"Electricity", "Water", "Internet", "Salaries", "Maintenance", "Cleaning", "Fuel", "Rent", "Supplies", "Transport", "Other"}
var money = regexp.MustCompile("^[0-9]{1,12}([.][0-9]{1,2})?$")
var uuid = regexp.MustCompile("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")

const staffSQL = `SELECT DISTINCT u.id,u.name FROM assignments a JOIN users u ON u.id=a.user_id
 JOIN memberships m ON m.user_id=u.id AND m.tenant_id=a.tenant_id
 WHERE a.tenant_id=$1 AND (a.hotel_id=$2 OR a.hotel_id IS NULL) AND m.active AND u.active`

func List(ctx context.Context, tx pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	start, e := time.Parse(time.DateOnly, b.S("from"))
	end, f := time.Parse(time.DateOnly, b.S("to"))
	if e != nil || f != nil || start.Year() == 0 || end.Before(start) || end.After(start.AddDate(0, 0, 365)) {
		return nil, httpx.Bad("Select up to 366 days.")
	}
	return database.Object(ctx, tx, `SELECT
 ARRAY(SELECT name FROM hotel_expense_categories WHERE tenant_id=$1 AND hotel_id=$2 UNION SELECT d FROM unnest($5::text[]) d WHERE NOT EXISTS (SELECT FROM hotel_expense_categories WHERE tenant_id=$1 AND hotel_id=$2 AND default_name=d) ORDER BY 1) categories,
 CASE WHEN $6::boolean THEN (SELECT jsonb_agg(st ORDER BY name) FROM (`+staffSQL+`) st) END staff,
 $7::uuid current_user_id,
 COALESCE((SELECT jsonb_agg(r ORDER BY business_date DESC,created_at DESC) FROM (
 SELECT e.id,e.payer,e.xmin::text revision,e.business_date,e.paid_date,e.category,e.amount::text,e.reason,e.payee,e.method,e.paid_by,e.recorder,e.receipt_no,
 e.receipt<>'' AS attached,e.created_at,e.void_at,e.void_reason,u.name voided_by
 FROM hotel_expenses e LEFT JOIN users u ON u.id=e.void_by
 WHERE e.tenant_id=$1 AND e.hotel_id=$2 AND e.business_date BETWEEN $3::date AND $4::date
 ) r),'[]'::jsonb) entries`, s.Tenant, s.Hotel, b.S("from"), b.S("to"), defaults, s.Perm["expenses.create"], s.User.ID)
}

func Receipt(ctx context.Context, tx pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	if !uuid.MatchString(b.S("id")) {
		return nil, httpx.Bad("Choose an expense.")
	}
	return database.Object(ctx, tx, `SELECT receipt FROM hotel_expenses WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3`, s.Tenant, s.Hotel, b.S("id"))
}
func validImage(v string) bool {
	if v == "" {
		return true
	}
	head, data, ok := strings.Cut(v, ",")
	if !ok || len(data) > 800000 {
		return false
	}
	raw, err := base64.StdEncoding.DecodeString(data)
	if err != nil {
		return false
	}
	cfg, typ, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil || (typ != "jpeg" && typ != "png") || head != "data:image/"+typ+";base64" || cfg.Width > 4000 || cfg.Height > 4000 {
		return false
	}
	_, _, err = image.Decode(bytes.NewReader(raw))
	return err == nil
}

const insertCategory = `INSERT INTO hotel_expense_categories(tenant_id,hotel_id,name,created_by) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`

func Category(ctx context.Context, tx pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	if !s.Perm["expenses.view"] {
		return nil, httpx.Denied()
	}
	name := b.S("name")
	if name == "" || len([]rune(name)) > 50 || slices.ContainsFunc(defaults, func(v string) bool { return strings.EqualFold(name, v) }) {
		return nil, httpx.Bad("Enter a unique category name of up to 50 characters.")
	}
	tag, err := tx.Exec(ctx, insertCategory, s.Tenant, s.Hotel, name, s.User.ID)
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() == 0 {
		return nil, httpx.Bad("This category already exists.")
	}
	return map[string]string{"name": name}, nil
}

func Record(ctx context.Context, tx pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	if !s.Perm["expenses.view"] {
		return nil, httpx.Denied()
	}
	amount, cat, id := b.N("amount"), b.S("category"), b.S("id")
	if !money.MatchString(amount) || strings.Trim(amount, "0.") == "" {
		return nil, httpx.Bad("Enter a positive amount with up to two decimals.")
	}
	business, err := time.Parse(time.DateOnly, b.S("business_date"))
	if err != nil || business.Year() == 0 {
		return nil, httpx.Bad("Refresh to check the business date.")
	}
	date, err := time.Parse(time.DateOnly, b.S("paid_date"))
	if err != nil || date.Year() == 0 || !uuid.MatchString(id) || !uuid.MatchString(b.S("payer")) || !slices.Contains([]string{"Cash", "EVC Plus", "Mobile money", "Bank transfer", "Card"}, b.S("method")) {
		return nil, httpx.Bad("Check the payment date, payer and payment method.")
	}
	if b.S("reason") == "" || b.S("payee") == "" || len([]rune(b.S("reason"))) > 200 || len([]rune(b.S("payee"))) > 100 || len([]rune(b.S("receipt_no"))) > 60 || !validImage(b.S("receipt")) {
		return nil, httpx.Bad("Enter a reason and payee. Receipts must be PNG or JPEG up to 600 KB and 4000 pixels per side.")
	}
	if op == "expense-update" && (!s.Perm["expenses.create"] || !s.Perm["expenses.void"]) {
		return nil, httpx.Denied()
	}
	if slices.Contains(defaults, cat) {
		if _, err = tx.Exec(ctx, ensureDefault, s.Tenant, s.Hotel, cat, s.User.ID); err != nil {
			return nil, err
		}
	}
	if op == "expense-update" {
		return update(ctx, tx, s, b)
	}
	// Hold the open business date stable while night audit may be advancing it.
	tag, err := tx.Exec(ctx, `WITH hotel AS (SELECT h.business_date,t.currency,(now() AT TIME ZONE t.timezone)::date today
 FROM hotels h JOIN tenants t ON t.id=h.tenant_id WHERE h.tenant_id=$1 AND h.id=$2
 AND ($9::text <> 'EVC Plus' OR t.country='SO') FOR SHARE OF h)
 INSERT INTO hotel_expenses(tenant_id,hotel_id,id,business_date,paid_date,amount,currency,category,reason,payee,method,payer,paid_by,recorded_by,recorder,receipt_no,receipt)
 SELECT $1,$2,$3,h.business_date,$4::date,$5::numeric,h.currency,c.name,$7,$8,$9,p.id,p.name,u.id,u.name,$12,$13
 FROM hotel h,hotel_expense_categories c,(`+staffSQL+`) p,users u
 WHERE c.tenant_id=$1 AND c.hotel_id=$2 AND c.name=$6 AND p.id=$10 AND u.id=$11
 AND h.business_date=$14::date AND $4::date<=h.today ON CONFLICT DO NOTHING`,
		s.Tenant, s.Hotel, id, b.S("paid_date"), amount, cat, b.S("reason"), b.S("payee"), b.S("method"), b.S("payer"), s.User.ID, b.S("receipt_no"), b.S("receipt"), b.S("business_date"))
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() != 1 {
		return nil, httpx.Bad("Check the payment date, category and payer. Refresh to check for a duplicate or a new business date.")
	}
	return map[string]string{"id": id}, nil
}

func Void(ctx context.Context, tx pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	if !s.Perm["expenses.view"] {
		return nil, httpx.Denied()
	}
	if !uuid.MatchString(b.S("id")) || b.S("reason") == "" || len([]rune(b.S("reason"))) > 200 {
		return nil, httpx.Bad("Choose a payment and provide a reason.")
	}
	tag, err := tx.Exec(ctx, `UPDATE hotel_expenses SET void_at=now(),void_by=$3,void_reason=$4
 WHERE tenant_id=$1 AND hotel_id=$2 AND id=$5 AND void_at IS NULL`, s.Tenant, s.Hotel, s.User.ID, b.S("reason"), b.S("id"))
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() == 0 {
		return nil, httpx.Bad("Expense not found or already voided.")
	}
	return map[string]string{"id": b.S("id")}, nil
}
