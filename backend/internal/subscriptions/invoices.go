package subscriptions

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

const ViewInvoices = "invoices.view"
const Issue = "invoices.issue"
const Collect = "invoices.collect"
const Approve = "invoices.approve"

// Reading the pilot as JSON keeps reminders off on sites awaiting migration 30.
const reminderEligible = `b.number IS NOT NULL AND b.balance>0 AND NOT b.disputed AND b.due_date<=b.today+3
 AND (b.today<=b.due_date OR b.today>b.due_date+(SELECT a.grace_days FROM subscription_drafts sd JOIN hotel_agreements a ON a.tenant_id=sd.tenant_id AND a.id=sd.agreement_id WHERE sd.tenant_id=b.tenant_id AND sd.id=b.id))
 AND EXISTS(SELECT FROM invoice_settings WHERE enabled)
 AND EXISTS(SELECT FROM invoice_pilots p JOIN tenants t ON t.id=p.tenant_id
 JOIN hotels h ON h.tenant_id=p.tenant_id AND h.id=p.hotel_id
 WHERE p.tenant_id=b.tenant_id AND p.hotel_id=b.hotel_id AND t.active AND h.active
 AND to_jsonb(p)->>'reminders'='true')`

const OwnerReminderCount = `SELECT count(*) FROM invoice_balances b WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND ` + reminderEligible

// Monetary values stay decimal strings in transit. Owner responses omit
// pending internal corrections, operator identities and payment references.
const invoiceRows = `SELECT b.id,b.tenant_id,b.hotel_id,b.month,b.property_name,b.payer,b.plan_name,b.currency,
 d.commission_rate>0 AS variable_fee,
 CASE WHEN $3::boolean AND d.commission_rate>0 THEN jsonb_build_object(
  'rate',d.commission_rate::text,'base',d.room_sales::text,'commission',d.commission_amount::text,
  'fixed',(d.amount-d.commission_amount)::text,'nights',d.charged_nights,'days',d.daily_sales) END calculation,
 EXISTS(SELECT FROM invoice_pilots p WHERE p.tenant_id=b.tenant_id AND p.hotel_id=b.hotel_id) AS pilot,
 CASE WHEN $4::boolean AND ` + reminderEligible + ` THEN b.due_date-b.today END AS reminder_days,
 b.subtotal::text,b.number::text,b.issuer,b.issued,b.tax_percent::text,b.tax::text,b.today,b.due_date,
 b.total::text,b.paid::text,b.credited::text,b.balance::text,b.version::text,b.disputed,
 CASE WHEN b.subtotal=0 THEN 'No fee' WHEN b.number IS NULL THEN 'Draft' WHEN b.balance=0 AND b.credited>0 THEN 'Settled'
 WHEN b.balance=0 THEN 'Paid' WHEN b.today>b.due_date THEN 'Overdue'
 WHEN b.paid>0 OR b.credited>0 THEN 'Partial' ELSE 'Open' END status,
 (SELECT coalesce(jsonb_agg(jsonb_build_object(
 'number',e.number::text,'kind',e.kind,'amount',e.amount::text,'method',e.method,'posted',e.posted,
 'reference',CASE WHEN $2::text='' THEN e.reference END,
 'reason',CASE WHEN $2::text='' OR e.kind IN ('dispute','resolve') THEN e.reason END,
 'target',CASE WHEN $2::text='' THEN e.target::text END,
 'actor',CASE WHEN $2::text='' THEN e.actor END) ORDER BY e.number),'[]')
 FROM invoice_events e WHERE e.tenant_id=b.tenant_id AND e.draft_id=b.id
 AND ($2::text='' OR e.kind IN ('payment','credit','reverse','dispute','resolve'))) events
 FROM invoice_balances b JOIN subscription_drafts d ON d.tenant_id=b.tenant_id AND d.id=b.id
 WHERE b.tenant_id=$1 AND ($2::text='' OR (b.hotel_id::text=$2 AND b.number IS NOT NULL))
 ORDER BY b.month DESC,b.property_name,b.id`

const InvoiceSummary = `SELECT coalesce(jsonb_agg(r),'[]') FROM (` + invoiceRows + `) r`

func Settings(ctx context.Context, tx pgx.Tx) (json.RawMessage, error) {
	settings, err := database.Object(ctx, tx, `SELECT issuer,tax_percent::text,due_days FROM invoice_settings WHERE enabled`)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return settings, err
}

func Owner(ctx context.Context, tx pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	if op == "owner-contact" || op == "owner-dispute" {
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,31))", s.Tenant); err != nil {
			return nil, err
		}
	}
	level, err := BillingLevel(ctx, tx, s)
	if err != nil {
		return nil, err
	}
	if level == "hidden" {
		return nil, httpx.Denied()
	}
	if op == "owner-terms" {
		return database.List(ctx, tx, ownerTerms, s.Tenant, s.User.ID, s.Hotel)
	}
	if op == "owner-contact" && level == "manager" {
		return updateContact(ctx, tx, s, b)
	}
	if op == "owner-invoices" {
		return database.List(ctx, tx, invoiceRows, s.Tenant, s.Hotel, true, level == "manager")
	}
	if level != "manager" || b.S("kind") != "dispute" {
		return nil, httpx.Denied()
	}
	return record(ctx, tx, s.Tenant, s.Hotel, s.User.ID, b, false)
}

func PostInvoice(ctx context.Context, tx pgx.Tx, user, country string, caps map[string]bool, b request.Input) (any, error) {
	permission := map[string]string{"issue": Issue, "payment": Collect, "credit_request": Issue, "reverse_request": Collect,
		"approve": Approve, "reject": Approve, "resolve": Issue, "dispute": Issue}[b.S("kind")]
	if permission == "" || !caps[ViewInvoices] || !caps[permission] {
		return nil, httpx.Denied()
	}
	tenant, hotel := b.S("tenant_id"), b.S("hotel_id")
	if err := database.SetTenant(ctx, tx, tenant); err != nil {
		return nil, err
	}
	var ok bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM tenants t JOIN hotels h ON h.tenant_id=t.id
 WHERE t.id=$1 AND h.id=$2 AND t.country=$3 AND NOT t.smoke_test)`, tenant, hotel, country).Scan(&ok); err != nil {
		return nil, err
	}
	if !ok {
		return nil, httpx.Denied()
	}
	if b.S("kind") == "issue" {
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,31))", tenant); err != nil {
			return nil, err
		}
	}
	return record(ctx, tx, tenant, hotel, user, b, caps[access.CapHotelSalesView])
}

func record(ctx context.Context, tx pgx.Tx, tenant, hotel, user string, b request.Input, sales bool) (any, error) {
	id, key, kind := b.S("id"), b.S("request_id"), b.S("kind")
	if key == "" || id == "" || !b.B("confirmed") {
		return nil, httpx.Bad("Review and confirm this action.")
	}
	raw, err := json.Marshal(b)
	if err != nil {
		return nil, err
	}
	fingerprint := fmt.Sprintf("%x", sha256.Sum256(raw))
	// Serialize even the first issue, with a new read-committed snapshot after waiting.
	if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,0))`, id); err != nil {
		return nil, err
	}
	var number, prior string
	err = tx.QueryRow(ctx, `SELECT number::text,fingerprint FROM invoice_events
 WHERE tenant_id=$1 AND hotel_id=$2 AND draft_id=$3 AND request_id=$4 AND actor=$5`, tenant, hotel, id, key, user).Scan(&number, &prior)
	if err == nil {
		if prior != fingerprint {
			return nil, httpx.Conflict("Request already used for a different action.")
		}
		return map[string]string{"number": number}, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}
	var version, day string
	var issued, disputed bool
	err = tx.QueryRow(ctx, `SELECT version::text,number IS NOT NULL,disputed,to_char(today,'YYYY-MM-DD')
 FROM invoice_balances WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3`, tenant, hotel, id).Scan(&version, &issued, &disputed, &day)
	if err != nil {
		return nil, err
	}
	if version != b.S("version") || issued == (kind == "issue") {
		return nil, httpx.Conflict("Invoice changed. Refresh and review the latest balance.")
	}
	if kind != "dispute" {
		var allowed bool
		if err = tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM invoice_pilots WHERE tenant_id=$1 AND hotel_id=$2)", tenant, hotel).Scan(&allowed); err != nil {
			return nil, err
		}
		if !allowed {
			return nil, httpx.Conflict("Billing is disabled for this hotel.")
		}
	}
	if kind == "issue" {
		var manager bool
		if err = tx.QueryRow(ctx, "SELECT "+managerExists, tenant, hotel).Scan(&manager); err != nil {
			return nil, err
		}
		if !manager {
			return nil, httpx.Conflict("Assign a billing manager before issuing an invoice.")
		}
		if err = verifyDraft(ctx, tx, tenant, hotel, id, sales); err != nil {
			return nil, err
		}
		err = tx.QueryRow(ctx, `INSERT INTO invoice_events(tenant_id,hotel_id,draft_id,actor,request_id,fingerprint,kind,posted,
   issuer,tax_percent,tax,amount,due_date)
   SELECT b.tenant_id,b.hotel_id,b.id,$4,$5,$6,'issue',b.today,s.issuer,s.tax_percent,
   round(b.subtotal*s.tax_percent/100,2),b.subtotal+round(b.subtotal*s.tax_percent/100,2),b.today+s.due_days
   FROM invoice_balances b CROSS JOIN invoice_settings s WHERE b.tenant_id=$1 AND b.hotel_id=$2 AND b.id=$3
   AND s.enabled AND s.issuer=$7 AND s.tax_percent::text=$8 AND s.due_days::text=$9 AND b.today::text=$10
   RETURNING number::text`, tenant, hotel, id, user, key, fingerprint, b.S("issuer"), b.S("tax_percent"), b.N("due_days"), b.S("today")).Scan(&number)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, httpx.Conflict("Issuance is disabled or the terms changed. Refresh before issuing.")
		}
	} else {
		var enabled bool
		if err = tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM invoice_settings WHERE enabled)").Scan(&enabled); err != nil {
			return nil, err
		}
		if !enabled && kind != "dispute" {
			return nil, httpx.Conflict("Billing is disabled.")
		}
		amount, reason, ref := "0", b.S("reason"), ""
		var method, target any
		if kind != "payment" && (len([]rune(reason)) < 3 || len([]rune(reason)) > 300) {
			return nil, httpx.Bad("Enter a reason of 3–300 characters.")
		}
		if kind == "payment" || kind == "credit_request" {
			amount = b.N("amount")
			if !price.MatchString(amount) || strings.Trim(amount, "0.") == "" {
				return nil, httpx.Bad("Enter a positive amount with up to two decimals.")
			}
		}
		switch kind {
		case "payment":
			method = b.S("method")
			ref = b.S("reference")
			if disputed {
				return nil, httpx.Conflict("Resolve the dispute before collecting.")
			}
			if (method != "CASH" && method != "BANK" && method != "MOBILE_MANUAL") || len([]rune(ref)) > 100 {
				return nil, httpx.Bad("Check the payment method and reference.")
			}
			reason = ""
		case "credit_request":
		case "resolve", "dispute":
			if disputed == (kind == "dispute") {
				return nil, httpx.Conflict("Check the current dispute status.")
			}
		case "approve", "reject", "reverse_request":
			n, parseErr := strconv.ParseInt(b.S("target"), 10, 64)
			if parseErr != nil {
				return nil, httpx.Bad("Select an existing payment or request.")
			}
			target = n
			var source, actor, original string
			err = tx.QueryRow(ctx, `SELECT kind,actor::text,amount::text FROM invoice_events WHERE tenant_id=$1 AND draft_id=$2 AND number=$3`, tenant, id, n).Scan(&source, &actor, &original)
			if err != nil {
				return nil, err
			}
			if kind == "reverse_request" {
				if source != "payment" {
					return nil, httpx.Bad("Select a receipt.")
				}
				var exists bool
				err = tx.QueryRow(ctx, `SELECT EXISTS (SELECT FROM invoice_events r WHERE r.tenant_id=$1 AND r.draft_id=$2 AND r.target=$3 AND r.kind='reverse_request'
      AND NOT EXISTS(SELECT FROM invoice_events d WHERE d.tenant_id=$1 AND d.target=r.number AND d.kind='reject'))`, tenant, id, n).Scan(&exists)
				if err != nil {
					return nil, err
				}
				if exists {
					return nil, httpx.Conflict("This receipt already has a reversal request.")
				}
				amount = original
			} else {
				if actor == user {
					return nil, httpx.Denied()
				}
				if source != "reverse_request" && source != "credit_request" {
					return nil, httpx.Bad("Select a correction request.")
				}
				if kind == "approve" {
					kind = strings.TrimSuffix(source, "_request")
					amount = original
				}
			}
		default:
			return nil, httpx.Denied()
		}
		err = tx.QueryRow(ctx, `INSERT INTO invoice_events(tenant_id,hotel_id,draft_id,actor,request_id,fingerprint,kind,posted,
   amount,method,reference,reason,target)
   SELECT tenant_id,hotel_id,id,$4,$5,$6,$7,$8::text::date,$9::numeric,$10,$11,$12,$13 FROM invoice_balances
   WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3 AND ($7::text NOT IN ('payment','credit','credit_request') OR $9::numeric<=balance)
   RETURNING number::text`, tenant, hotel, id, user, key, fingerprint, kind, day, amount, method, ref, reason, target).Scan(&number)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, httpx.Conflict("Amount exceeds the remaining invoice balance.")
		}
	}
	var pe *pgconn.PgError
	if errors.As(err, &pe) && pe.Code == "23505" {
		return nil, httpx.Conflict("Already recorded. Check the receipt reference or correction history.")
	}
	if err != nil {
		return nil, err
	}
	return map[string]string{"number": number}, nil
}
