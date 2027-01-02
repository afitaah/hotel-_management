package billing

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"strings"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func GetFolios(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	return database.List(c, x, sqlGetFoliosSelect, t, h, b.Offset())
}

func GetFolioEntries(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	var folio any
	if id := b.S("folio_id"); id != "" {
		folio = id
	}
	return database.List(c, x, sqlGetFolioEntriesSelect, t, h, folio)
}

func PostCharge(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	u := s.User.ID
	if e := database.LockHotel(c, x, t, h); e != nil {
		return nil, e
	}
	kind := "CHARGE"
	if op != "payment" && (strings.EqualFold(b.S("category"), "ROOM") || strings.EqualFold(b.S("category"), "TAX") || strings.EqualFold(b.S("category"), "WAIVER")) {
		return nil, httpx.Bad("Room nights and tax lines are posted by the system. Choose another category.")
	}
	if op == "payment" {
		kind = "PAYMENT"
		switch b.S("category") {
		case "CASH", "BANK", "MOBILE_MANUAL":
		default:
			return nil, httpx.Bad("Choose cash, bank or manual mobile payment.")
		}
		if b.S("reference") == "" {
			var id [16]byte
			if _, err := rand.Read(id[:]); err != nil {
				return nil, err
			}
			b["reference"], _ = json.Marshal(b.S("category") + "-" + hex.EncodeToString(id[:]))
		}
	}
	if b.S("reference") == "" || (strings.HasPrefix(b.S("reference"), "NIGHT-") || strings.HasPrefix(b.S("reference"), "REV-") || strings.HasPrefix(b.S("reference"), "REFUND-ADJ-")) || b.S("description") == "" {
		return nil, httpx.Bad("Description and unique non-reserved reference required.")
	}
	amount := b.N("amount")
	var positive bool
	if e := x.QueryRow(c, `SELECT $1::numeric > 0 AND $1::numeric < 1000000000000 AND round($1::numeric,2)=$1::numeric`, amount).Scan(&positive); e != nil || !positive {
		return nil, httpx.Bad("Enter a positive amount with at most two decimal places.")
	}
	if kind == "PAYMENT" && b.B("allow_credit") {
		if !b.B("received") {
			return nil, httpx.Bad("Review the guest credit and confirm receipt.")
		}
		var balance json.Number
		if json.Unmarshal(b["expected_balance"], &balance) != nil || balance == "" {
			return nil, httpx.Bad("The current balance is required.")
		}
		result, err := x.Exec(c, sqlAdvancePayment, t, h, b.S("id"), b.S("category"), amount, b.S("reference"), u, balance.String())
		if err != nil {
			return nil, err
		}
		if result.RowsAffected() != 1 {
			return nil, httpx.Conflict("The stay or balance changed. Refresh the guest account before taking an advance.")
		}
		return map[string]bool{"ok": true}, nil
	}
	if kind == "PAYMENT" {
		var allowed bool
		e := x.QueryRow(c, sqlPaymentWithinBalance, t, h, b.S("id"), amount).Scan(&allowed)
		if e != nil {
			return nil, httpx.Bad("Enter a valid payment amount.")
		}
		if !allowed {
			return nil, httpx.Conflict("Review the amount due. Advance payments require an open, checked-in stay and confirmation.")
		}
	}
	v, e := database.Exec(c, x, sqlPostChargeInsert, t, h, b.S("id"), kind, b.S("category"), b.S("description"), amount, b.S("reference"), u)
	if e != nil {
		return nil, e
	}
	if kind == "CHARGE" && b.B("apply_tax") {
		taxRef := b.S("reference") + "-TAX"
		_, taxErr := database.Exec(c, x, sqlPostTaxInsert, t, h, b.S("id"), amount, taxRef, u)
		if taxErr != nil {
			return nil, taxErr
		}
	}
	if kind == "PAYMENT" {
		_, e = x.Exec(c, closeSettledAccount, t, h, b.S("id"))
	}
	return v, e
}

func WaiveBalance(c context.Context, x pgx.Tx, s access.Scope, folio, reason, amount string) error {
	_, err := x.Exec(c, waiveBalance, s.Tenant, s.Hotel, folio, reason, s.User.ID, amount)
	return err
}

func PostReverse(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	u := s.User.ID
	if e := database.LockHotel(c, x, t, h); e != nil {
		return nil, e
	}
	if b.S("description") == "" {
		return nil, httpx.Bad("Reason is required.")
	}
	return database.Exec(c, x, sqlPostReverseInsert, t, h, b.S("id"), b.S("description"), u, false)
}

// PostRefundCredit clears a negative folio balance by reversing payments (and
// re-posting any leftover collection) so checkout can require exact zero.
func PostRefundCredit(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	u := s.User.ID
	if e := database.LockHotel(c, x, t, h); e != nil {
		return nil, e
	}
	folioID := b.S("id")
	reason := b.S("description")
	if folioID == "" || reason == "" {
		return nil, httpx.Bad("Folio and reason are required.")
	}
	var open bool
	var balStr, pending string
	if e := x.QueryRow(c, sqlFolioOpenBalance, t, h, folioID).Scan(&open, &balStr, &pending); e != nil {
		return nil, httpx.Conflict("Folio was not found or is closed.")
	}
	if !open {
		return nil, httpx.Conflict("Closed folios cannot be adjusted.")
	}
	var hasCredit bool
	if e := x.QueryRow(c, `SELECT $1::numeric < 0`, balStr).Scan(&hasCredit); e != nil || !hasCredit {
		return nil, httpx.Bad("No credit remains after room nights. Refresh the guest account.")
	}
	var remaining string
	if e := x.QueryRow(c, `SELECT (-($1::numeric))::text`, balStr).Scan(&remaining); e != nil {
		return nil, e
	}
	if amount := b.N("expected_refund"); amount != "" {
		var matches bool
		if err := x.QueryRow(c, "SELECT $1::numeric=$2::numeric", amount, remaining).Scan(&matches); err != nil || !matches {
			return nil, httpx.Conflict("The refundable amount changed. Refresh the guest account.")
		}
	}
	rows, e := x.Query(c, sqlUnreversedPayments, t, h, folioID)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	type pay struct{ id, category, amount string }
	var payments []pay
	for rows.Next() {
		var p pay
		if e := rows.Scan(&p.id, &p.category, &p.amount); e != nil {
			return nil, e
		}
		payments = append(payments, p)
	}
	if e := rows.Err(); e != nil {
		return nil, e
	}
	for _, p := range payments {
		var stillDue bool
		if e := x.QueryRow(c, `SELECT $1::numeric > 0`, remaining).Scan(&stillDue); e != nil {
			return nil, e
		}
		if !stillDue {
			break
		}
		if _, e := database.Exec(c, x, sqlPostReverseInsert, t, h, p.id, reason, u, true); e != nil {
			return nil, e
		}
		var larger bool
		if e := x.QueryRow(c, `SELECT $1::numeric > $2::numeric`, p.amount, remaining).Scan(&larger); e != nil {
			return nil, e
		}
		if larger {
			var repost string
			if e := x.QueryRow(c, `SELECT ($1::numeric - $2::numeric)::text`, p.amount, remaining).Scan(&repost); e != nil {
				return nil, e
			}
			ref := "REFUND-ADJ-" + strings.ReplaceAll(p.id, "-", "")
			if len(ref) > 28 {
				ref = ref[:28]
			}
			if _, e := database.Exec(c, x, sqlPostRefundRepost, t, h, folioID, p.category, "Collection after credit refund", repost, ref, u, pending); e != nil {
				return nil, e
			}
			remaining = "0"
			break
		}
		if e := x.QueryRow(c, `SELECT ($1::numeric - $2::numeric)::text`, remaining, p.amount).Scan(&remaining); e != nil {
			return nil, e
		}
	}
	var left bool
	if e := x.QueryRow(c, `SELECT $1::numeric > 0`, remaining).Scan(&left); e != nil {
		return nil, e
	}
	if left {
		return nil, httpx.Conflict("Not enough unreversed payments to clear the folio credit.")
	}
	_, e = x.Exec(c, closeSettledAccount, t, h, folioID)
	return map[string]bool{"ok": true}, e
}
