package expenses

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

const ensureDefault = `INSERT INTO hotel_expense_categories(tenant_id,hotel_id,name,created_by,default_name)
 VALUES($1,$2,$3,$4,$3) ON CONFLICT DO NOTHING`

func Rename(ctx context.Context, tx pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	if !s.Perm["expenses.view"] || !s.Perm["expenses.create"] || !s.Perm["expenses.void"] {
		return nil, httpx.Denied()
	}
	old, name := b.S("original"), b.S("name")
	if old == "" || name == "" || old == name || len([]rune(name)) > 50 {
		return nil, httpx.Bad("Choose a different, unique category name up to 50 characters.")
	}
	reserved := ""
	for _, d := range defaults {
		if strings.EqualFold(name, d) {
			reserved = d
			break
		}
	}
	builtin := slices.Contains(defaults, old)
	if builtin {
		if _, err := tx.Exec(ctx, ensureDefault, s.Tenant, s.Hotel, old, s.User.ID); err != nil {
			return nil, err
		}
	}
	tag, err := tx.Exec(ctx, `UPDATE hotel_expense_categories SET name=$4,
 default_name=CASE WHEN $5 THEN $3 ELSE default_name END
 WHERE tenant_id=$1 AND hotel_id=$2 AND name=$3 AND ($6::text='' OR default_name=$6 OR ($5 AND name=$6))`, s.Tenant, s.Hotel, old, name, builtin, reserved)
	var pg *pgconn.PgError
	if errors.As(err, &pg) && pg.Code == "23505" {
		return nil, httpx.Bad("This category already exists.")
	}
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() != 1 {
		return nil, httpx.Conflict("Category changed or the new name is reserved. Refresh and try again.")
	}
	return map[string]any{"before": map[string]any{"name": old}, "after": map[string]any{"name": name}}, nil
}

// Keep the original business date, currency and recorder. Never copy image data to audit logs.
const snapshot = `jsonb_build_object('id',e.id,'amount',e.amount,'category',e.category,
 'method',e.method,'paid_date',e.paid_date,'payer',e.payer,'reason',e.reason,'payee',e.payee,
 'receipt_no',e.receipt_no,'attached',e.receipt<>'')`

func update(ctx context.Context, tx pgx.Tx, s access.Scope, b request.Input) (any, error) {
	var before, after json.RawMessage
	err := tx.QueryRow(ctx, `SELECT `+snapshot+` FROM hotel_expenses e
 WHERE e.tenant_id=$1 AND e.hotel_id=$2 AND e.id=$3 AND e.void_at IS NULL
 AND e.xmin::text=$4 AND e.business_date=$5::date FOR UPDATE`, s.Tenant, s.Hotel, b.S("id"), b.S("revision"), b.S("business_date")).Scan(&before)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, httpx.Conflict("Expense changed or was voided. Refresh and try again.")
	}
	if err != nil {
		return nil, err
	}
	err = tx.QueryRow(ctx, `UPDATE hotel_expenses e SET amount=$4::numeric,paid_date=$5::date,category=c.name,
 reason=$7,payee=$8,method=$9,payer=p.id,paid_by=p.name,receipt_no=$11,receipt=COALESCE(NULLIF($12,''),e.receipt)
 FROM tenants t,hotel_expense_categories c,(`+staffSQL+`) p
 WHERE e.tenant_id=$1 AND e.hotel_id=$2 AND e.id=$3 AND e.void_at IS NULL
 AND t.id=$1 AND ($9::text <> 'EVC Plus' OR t.country='SO') AND $5::date<=(now() AT TIME ZONE t.timezone)::date
 AND c.tenant_id=$1 AND c.hotel_id=$2 AND c.name=$6 AND p.id=$10 RETURNING `+snapshot,
		s.Tenant, s.Hotel, b.S("id"), b.N("amount"), b.S("paid_date"), b.S("category"), b.S("reason"), b.S("payee"),
		b.S("method"), b.S("payer"), b.S("receipt_no"), b.S("receipt")).Scan(&after)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, httpx.Bad("Check the category, payer, payment method and paid date.")
	}
	if err != nil {
		return nil, err
	}
	return map[string]any{"id": b.S("id"), "before": before, "after": after}, nil
}
