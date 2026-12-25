package platform

import (
	"context"
	"errors"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/audit"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

var branchCode = regexp.MustCompile("^[A-Za-z0-9_-]+$")

func createBranch(ctx context.Context, tx pgx.Tx, country string, b request.Input, event *audit.Event) (any, error) {
	tenant, name, code, tax := b.S("tenant_id"), b.S("name"), b.S("code"), b.N("tax_rate")
	if name == "" || !branchCode.MatchString(code) {
		return nil, httpx.Bad("Enter a branch name and a code using letters, numbers, hyphens or underscores.")
	}
	if !request.ValidTaxRate(tax) {
		return nil, httpx.Bad("Enter a tax percentage from 0 to 100 with up to two decimals.")
	}
	code = strings.ToUpper(code)
	if err := database.SetTenant(ctx, tx, tenant); err != nil {
		return nil, err
	}
	// Serialize with suspension and use the company's own local date.
	var zone string
	err := tx.QueryRow(ctx, "SELECT timezone FROM tenants WHERE id=$1 AND country=$2 AND active AND NOT smoke_test FOR UPDATE", tenant, country).Scan(&zone)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, httpx.Conflict("Choose an active business and refresh the list.")
	}
	if err != nil {
		return nil, err
	}
	var id string
	err = tx.QueryRow(ctx, `INSERT INTO hotels(tenant_id,code,name,tax_rate,business_date)
		SELECT $1::uuid,$2,$3,$4::numeric,(now() AT TIME ZONE $5)::date
		WHERE NOT EXISTS (SELECT 1 FROM hotels WHERE tenant_id=$1 AND upper(code)=$2)
		ON CONFLICT (tenant_id,code) DO NOTHING RETURNING id::text`, tenant, code, name, tax, zone).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, httpx.Conflict("This business already uses that branch code. Choose another code.")
	}
	if err != nil {
		return nil, err
	}
	event.Tenant, event.Hotel, event.Action, event.Target = tenant, id, "branch.create", name
	event.Detail = map[string]any{"after": map[string]any{"code": code, "name": name, "tax_rate": tax, "active": true}}
	return map[string]any{"ok": true, "hotel_id": id}, nil
}
