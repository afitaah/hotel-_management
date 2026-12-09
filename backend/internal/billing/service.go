package billing

import (
	"context"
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
	return database.List(c, x, sqlGetFoliosSelect, t, h)
}

func GetFolioEntries(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	return database.List(c, x, sqlGetFolioEntriesSelect, t, h)
}

func PostCharge(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	u := s.User.ID
	if e := database.LockHotel(c, x, t, h); e != nil {
		return nil, e
	}
	kind := "CHARGE"
	if op == "payment" {
		kind = "PAYMENT"
	}
	if b.S("reference") == "" || (strings.HasPrefix(b.S("reference"), "NIGHT-") || strings.HasPrefix(b.S("reference"), "REV-")) || b.S("description") == "" {
		return nil, httpx.Bad("Description and unique non-reserved reference required.")
	}
	if kind == "PAYMENT" && b.S("category") != "CASH" && b.S("category") != "BANK" && b.S("category") != "MOBILE_MANUAL" {
		return nil, httpx.Bad("Select a supported manual payment method.")
	}
	amount := b.N("amount")
	var positive bool
	if e := x.QueryRow(c, `SELECT $1::numeric > 0`, amount).Scan(&positive); e != nil || !positive {
		return nil, httpx.Bad("Amount must be greater than zero.")
	}
	if kind == "PAYMENT" {
		var allowed bool
		e := x.QueryRow(c, sqlPaymentWithinBalance, b.S("id"), amount).Scan(&allowed)
		if e != nil {
			return nil, httpx.Bad("Enter a valid payment amount.")
		}
		if !allowed {
			return nil, httpx.Conflict("Payment cannot exceed the outstanding folio balance.")
		}
	}
	return database.Exec(c, x, sqlPostChargeInsert, t, h, b.S("id"), kind, b.S("category"), b.S("description"), amount, b.S("reference"), u)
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
	return database.Exec(c, x, sqlPostReverseInsert, t, h, b.S("id"), b.S("description"), u)
}
