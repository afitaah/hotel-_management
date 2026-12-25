package subscriptions

import (
	"context"
	"encoding/json"
	"net/mail"
	"os"

	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

// Railway deploys application code separately from owner-run migrations.
// Never resolve a missing site table through another schema on the search path.
func Ready(ctx context.Context, tx pgx.Tx) (bool, error) {
	if os.Getenv("HMS_ENV") == "production" && os.Getenv("HMS_BILLING_ENABLED") != "true" {
		return false, nil
	}
	var ready bool
	err := tx.QueryRow(ctx, `SELECT NOT EXISTS (
	 SELECT FROM (VALUES
	 ('subscription_plans','commission_rate'),('hotel_agreements','grace_days'),
	 ('hotel_agreements','fixed_share'),('subscription_drafts','source_digest'),
	 ('invoice_settings','enabled'),('invoice_pilots','reminders'),('invoice_events','kind'),
	 ('invoice_balances','balance'),('billing_access_events','contact_email'),
	 ('billing_members','revision')) AS required(tbl,col)
	 WHERE NOT EXISTS (SELECT FROM pg_catalog.pg_attribute a
	  WHERE a.attrelid=to_regclass(format('%I.%I',current_schema(),required.tbl))
	  AND a.attname=required.col AND NOT a.attisdropped))`).Scan(&ready)
	return ready, err
}

// Do not grant billing access to platform sessions or via role names.
func BillingLevel(ctx context.Context, tx pgx.Tx, s access.Scope) (string, error) {
	if s.Mode != access.ModeMember || s.User.Platform || !s.Perm["dashboard.view"] {
		return "hidden", nil
	}
	if installed, err := Ready(ctx, tx); err != nil || !installed {
		return "hidden", err
	}
	var level string
	err := tx.QueryRow(ctx, `SELECT coalesce((SELECT m.level FROM billing_members m JOIN tenants t ON t.id=m.tenant_id
 JOIN hotels h ON h.id=m.hotel_id AND h.tenant_id=t.id WHERE m.tenant_id=$1 AND m.hotel_id=$2 AND m.user_id=$3
 AND t.active AND h.active AND NOT t.smoke_test),'hidden')`, s.Tenant, s.Hotel, s.User.ID).Scan(&level)
	return level, err
}

const managerExists = `EXISTS(SELECT FROM billing_members m WHERE m.tenant_id=$1 AND m.hotel_id=$2 AND m.level='manager')`

func changeAccess(ctx context.Context, tx pgx.Tx, tenant, actor string, b request.Input) (any, error) {
	var targets []struct {
		Hotel    string `json:"hotel_id"`
		Revision string `json:"revision"`
	}
	if json.Unmarshal(b["targets"], &targets) != nil || len(targets) == 0 {
		return nil, httpx.Bad("Choose the branches to update.")
	}
	for _, target := range targets {
		b["revision"], _ = json.Marshal(target.Revision)
		if _, err := setAccess(ctx, tx, tenant, target.Hotel, actor, b); err != nil {
			return nil, err
		}
	}
	return map[string]bool{"ok": true}, nil
}

func setAccess(ctx context.Context, tx pgx.Tx, tenant, hotel, actor string, b request.Input) (any, error) {
	level, reason := b.S("level"), b.S("reason")
	if (level != "hidden" && level != "view" && level != "manager") || len([]rune(reason)) < 3 || len([]rune(reason)) > 200 || !b.B("confirmed") {
		return nil, httpx.Bad("Select access and confirm a reason for the change.")
	}
	tag, err := tx.Exec(ctx, `INSERT INTO billing_access_events(tenant_id,hotel_id,user_id,level,actor,reason)
 SELECT tenant_id,hotel_id,user_id,$4,$5,$6 FROM billing_members
 WHERE tenant_id=$1 AND hotel_id=$2 AND user_id=$3 AND revision=$7 AND level<>$4`, tenant, hotel, b.S("user_id"), level, actor, reason, b.S("revision"))
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() != 1 {
		return nil, httpx.Conflict("Membership or access changed. Refresh and review.")
	}
	var orphan bool
	err = tx.QueryRow(ctx, `SELECT NOT `+managerExists+` AND (EXISTS(SELECT FROM hotel_agreements WHERE tenant_id=$1 AND hotel_id=$2
 AND coalesce(stopped_from,ends)>starts AND coalesce(stopped_from,ends)>(now() AT TIME ZONE timezone)::date)
 OR EXISTS(SELECT FROM invoice_balances WHERE tenant_id=$1 AND hotel_id=$2 AND balance>0))`, tenant, hotel).Scan(&orphan)
	if err != nil {
		return nil, err
	}
	if orphan {
		return nil, httpx.Conflict("Assign another billing manager before removing the last one.")
	}
	return map[string]bool{"ok": true}, nil
}

func updateContact(ctx context.Context, tx pgx.Tx, s access.Scope, b request.Input) (any, error) {
	email := b.S("email")
	address, err := mail.ParseAddress(email)
	if err != nil || address.Address != email || len(email) > 254 {
		return nil, httpx.Bad("Enter a valid billing contact email.")
	}
	tag, err := tx.Exec(ctx, `INSERT INTO billing_access_events(tenant_id,hotel_id,user_id,level,actor,reason,contact_email)
 SELECT tenant_id,hotel_id,user_id,level,user_id,'Updated own billing contact',$4 FROM billing_members
 WHERE tenant_id=$1 AND hotel_id=$2 AND user_id=$3 AND level='manager' AND revision=$5`, s.Tenant, s.Hotel, s.User.ID, email, b.S("revision"))
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() != 1 {
		return nil, httpx.Conflict("Billing access changed. Refresh before updating.")
	}
	return map[string]bool{"ok": true}, nil
}

const ownerTerms = `SELECT m.hotel_id,h.name hotel,m.level,t.currency,m.hotel_id=$3 AS selected,
 CASE WHEN m.level='manager' AND m.hotel_id=$3 THEN m.contact_email END AS contact_email,m.revision,
 (SELECT coalesce(sum(balance),0)::text FROM invoice_balances b WHERE b.tenant_id=m.tenant_id AND b.hotel_id=h.id AND b.number IS NOT NULL) outstanding,
 (SELECT coalesce(jsonb_agg(q ORDER BY q.starts DESC),'[]') FROM (
 SELECT p.name plan,coalesce(a.fixed_share,p.amount)::text amount,p.currency,p.commission_rate::text,
 a.coverage,a.grace_days,to_char(a.starts,'YYYY-MM') starts,
 to_char(coalesce(a.stopped_from,a.ends)-1,'YYYY-MM') last_month,
 to_char(now() AT TIME ZONE a.timezone,'YYYY-MM') current_month
 FROM hotel_agreements a JOIN subscription_plans p ON p.id=a.plan_id
 WHERE a.tenant_id=m.tenant_id AND a.hotel_id=h.id AND coalesce(a.stopped_from,a.ends)>a.starts) q) terms
 FROM billing_members m JOIN hotels h ON h.tenant_id=m.tenant_id AND h.id=m.hotel_id
 JOIN tenants t ON t.id=m.tenant_id
 WHERE m.tenant_id=$1 AND m.user_id=$2 AND m.level IN ('view','manager') AND h.active ORDER BY h.name`
