package reservations

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/billing"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/guests"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func GetReservations(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	return database.List(c, x, sqlGetReservationsSelect, t, h, b.Offset())
}

func PostReservations(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	if e := database.LockHotel(c, x, t, h); e != nil {
		return nil, e
	}
	rateOverride := b.N("nightly_rate")
	if rateOverride == "" {
		rateOverride = "0"
	}
	var overridePositive bool
	if e := x.QueryRow(c, `SELECT $1::numeric > 0`, rateOverride).Scan(&overridePositive); e != nil {
		return nil, httpx.Bad("Invalid rate override.")
	}
	if overridePositive {
		if e := access.Require(s, "reservations.rate_override"); e != nil {
			return nil, httpx.Denied()
		}
	} else {
		rateOverride = "0"
	}
	guestID := b.S("guest_id")
	if guestID == "" {
		return nil, httpx.Bad("Select a guest before confirming the reservation.")
	}
	available, err := guests.AvailableForReservation(c, x, s, guestID)
	if err != nil {
		return nil, err
	}
	if !available {
		return nil, httpx.Bad("Guest is unavailable at this property.")
	}
	roomID := b.S("room_id")
	arrival := b.S("arrival")
	departure := b.S("departure")
	if roomID == "" {
		return nil, httpx.Bad("Choose an available room.")
	}
	start, errStart := time.Parse(time.DateOnly, arrival)
	end, errEnd := time.Parse(time.DateOnly, departure)
	if errStart != nil || errEnd != nil || start.Year() == 0 || !end.After(start) {
		return nil, httpx.Bad("Choose valid dates with departure after arrival.")
	}
	if end.After(start.AddDate(0, 0, 366)) {
		return nil, httpx.Bad("Book up to 366 nights, then extend the stay if needed.")
	}
	occupants := 1
	if _, ok := b["occupants"]; ok {
		occupants, err = strconv.Atoi(b.N("occupants"))
		if err != nil || occupants < 1 || occupants > 2147483647 {
			return nil, httpx.Bad("Enter a positive whole number of guests.")
		}
	}
	var id, reference string
	e := x.QueryRow(c, sqlPostReservationsInsert, t, h, roomID, guestID, arrival, departure, rateOverride, occupants, b.B("daily_review"), b.B("flexible")).Scan(&id, &reference)
	if errors.Is(e, pgx.ErrNoRows) {
		return nil, httpx.Conflict("Room unavailable. Check occupancy, capacity and hotel status.")
	}
	if e != nil {
		return nil, e
	}
	if _, e = database.Exec(c, x, sqlPostReservationsInsert2, t, h, id); e != nil {
		return nil, e
	}
	if _, e = database.Exec(c, x, sqlPostReservationNightRates, t, h, id, rateOverride, roomID, arrival, departure); e != nil {
		return nil, e
	}
	if _, supplied := b["expected_total"]; supplied {
		var matches bool
		if e = x.QueryRow(c, sqlCheckReservationTotal, t, h, id, b.N("expected_total")).Scan(&matches); e != nil {
			return nil, e
		}
		if !matches {
			return nil, httpx.Conflict("The room price changed. Refresh rooms and review the new total before confirming.")
		}
	}
	return map[string]any{"ok": true, "id": id, "reference": reference}, nil
}

func PostCancel(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	if e := database.LockHotel(c, x, t, h); e != nil {
		return nil, e
	}
	status := "CANCELLED"
	if op == "no-show" {
		status = "NO_SHOW"
	}
	v, e := database.Exec(c, x, sqlPostCancelUpdate, t, h, b.S("id"), status)
	if e != nil {
		return nil, e
	}
	_, e = x.Exec(c, sqlPostCancelUpdate2, t, h, b.S("id"))
	return v, e
}

func PostCheckIn(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	u := s.User.ID
	if e := database.LockHotel(c, x, t, h); e != nil {
		return nil, e
	}
	id := b.S("id")
	var problem, arrival string
	var claimed bool
	e := x.QueryRow(c, sqlPostCheckInUpdate, t, h, id, u).Scan(&problem, &claimed, &arrival)
	if errors.Is(e, pgx.ErrNoRows) {
		return nil, httpx.Conflict("Reservation not found at this hotel. Refresh the booking register.")
	}
	if e != nil {
		return nil, e
	}
	if problem != "" {
		return nil, httpx.Conflict(problem)
	}
	if !claimed {
		return nil, httpx.Conflict("Reservation changed. Refresh the booking register.")
	}
	return billing.PostStayNight(c, x, t, h, u, id, arrival)
}

type checkoutReview struct {
	RoomCharges                 string `json:"room_charges"`
	Balance                     string `json:"balance"`
	Manager                     bool   `json:"manager"`
	settled                     bool
	room, departure, day, folio string
	Dates                       []string `json:"dates"`
	Pending                     string   `json:"pending"`
	Charges                     string   `json:"charges"`
	Paid                        string   `json:"paid"`
}

func readCheckout(c context.Context, x pgx.Tx, s access.Scope, id string) (checkoutReview, error) {
	var v checkoutReview
	var closed bool
	err := x.QueryRow(c, sqlPostCheckOutSelect, s.Tenant, s.Hotel, id).Scan(&v.settled, &v.room, &v.departure, &v.day, &v.folio, &v.Dates, &v.Pending, &v.Charges, &v.Paid, &closed, &v.Balance, &v.RoomCharges)
	if errors.Is(err, pgx.ErrNoRows) {
		return v, httpx.Conflict("This stay is no longer open. Refresh reservations.")
	}
	if err != nil {
		return v, err
	}
	if v.day > v.departure {
		return v, httpx.Conflict("Departure was " + v.departure + ". Open Stay Management to extend the stay through " + v.day + " or resolve a conflicting booking.")
	}
	if closed {
		return v, httpx.Conflict("A room charge is missing on a closed business day. Ask a manager to review " + v.Dates[0] + ".")
	}
	return v, nil
}

func GetCheckoutReview(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	v, err := readCheckout(c, x, s, b.S("id"))
	if err != nil {
		return nil, err
	}
	level, err := access.StaffAuthority(c, x, s)
	v.Manager = level != ""
	return v, err
}

func PostCheckOut(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	if e := database.LockHotel(c, x, t, h); e != nil {
		return nil, e
	}
	review, err := readCheckout(c, x, s, b.S("id"))
	if err != nil {
		return nil, err
	}
	room, departure, day, folio := review.room, review.departure, review.day, review.folio
	pay := b.B("collect_payment")
	if (pay || b.S("expected_date") != "") && b.S("expected_date") != day ||
		(pay || b.S("expected_departure") != "") && b.S("expected_departure") != departure {
		return nil, httpx.Conflict("The hotel date or stay changed. Reopen checkout before proceeding.")
	}
	if day < departure && b.S("expected_departure") != departure {
		return nil, httpx.Conflict("Review the scheduled departure before early checkout. Refresh reservations.")
	}
	after := map[string]any{"reservation_id": b.S("id"), "scheduled_departure": departure, "checkout_date": day, "early": day < departure}
	if b.S("expected_pending") != "" && b.S("expected_pending") != review.Pending {
		return nil, httpx.Conflict("Room charges changed. Refresh the checkout balance.")
	}
	if amount := b.S("expected_balance"); amount != "" && amount != review.Balance {
		return nil, httpx.Conflict("The amount changed. Refresh the checkout balance.")
	}
	mode := b.S("settlement")
	if mode != "" {
		if !access.Has(s, "folios.view") || b.S("folio_id") != folio || b.S("expected_date") != day || b.S("expected_departure") != departure || b.S("expected_balance") != review.Balance {
			return nil, httpx.Conflict("The stay or amount changed. Refresh checkout.")
		}
		if review.settled && len(review.Dates) == 0 {
			return nil, httpx.Conflict("Already settled. Refresh checkout.")
		}
		switch mode {
		case "later", "waive":
			level, err := access.StaffAuthority(c, x, s)
			if err != nil {
				return nil, err
			}
			if level == "" {
				return nil, httpx.Denied()
			}
			if b.S("reason") == "" {
				return nil, httpx.Bad("Enter a reason for this approval.")
			}
		case "refund", "credit":
			if !access.Has(s, "payments.refund") {
				return nil, httpx.Denied()
			}
			if pay || !b.B("confirmed_credit") {
				return nil, httpx.Bad("Confirm how the guest credit was handled.")
			}
		default:
			return nil, httpx.Bad("Choose a settlement method.")
		}
		after["settlement"] = mode
		after["reason"] = b.S("reason")
		after["approved_by"] = s.User.ID
	}
	if len(review.Dates) > 0 {
		if !access.Has(s, "folios.view") {
			return nil, httpx.Conflict("Ask a cashier with guest account access to review room nights and complete checkout.")
		}
		if b.S("expected_pending") != review.Pending || b.S("expected_date") != day || b.S("expected_departure") != departure || b.S("folio_id") != folio {
			return nil, httpx.Conflict("Reopen checkout to review unposted room nights before confirming.")
		}
		after["room_nights"] = review.Dates
		after["room_charges"] = review.Pending
		for _, date := range review.Dates {
			if _, err := billing.PostStayNight(c, x, t, h, s.User.ID, b.S("id"), date); err != nil {
				return nil, err
			}
		}
		review, err = readCheckout(c, x, s, b.S("id"))
		if err != nil {
			return nil, err
		}
		if len(review.Dates) > 0 {
			return nil, httpx.Conflict("Unable to post all room nights. Review the guest account.")
		}
	}
	if pay {
		if !access.Has(s, "payments.collect") || !access.Has(s, "folios.view") {
			return nil, httpx.Denied()
		}
		if review.settled || !b.B("received") || b.S("folio_id") != folio {
			return nil, httpx.Conflict("Verify this account and confirm the amount received.")
		}
		// The folio belongs to the locked stay. Reuse normal payment checks and
		// roll the whole transaction back if the balance changed or checkout fails.
		payment := request.Input{"id": b["folio_id"], "amount": b["amount"], "category": b["category"],
			"reference": b["reference"], "description": json.RawMessage(`"Payment at checkout"`)}
		if _, err := billing.PostCharge(c, x, s, "payment", payment); err != nil {
			return nil, err
		}
		review, err = readCheckout(c, x, s, b.S("id"))
		if err != nil {
			return nil, err
		}
		after["payment"] = map[string]any{"amount": b.N("amount"), "category": b.S("category"), "reference": payment.S("reference"), "folio_id": folio}
	}
	keepOpen := mode == "later" || mode == "credit"
	if mode != "" {
		credit := strings.HasPrefix(review.Balance, "-")
		if review.settled || credit != (mode == "refund" || mode == "credit") {
			return nil, httpx.Conflict("The balance no longer matches this choice. Refresh checkout.")
		}
		after["settlement_balance"] = review.Balance
		if mode == "refund" {
			refund := request.Input{"id": b["folio_id"], "description": json.RawMessage(`"Refund at checkout"`)}
			if _, err := billing.PostRefundCredit(c, x, s, "refund-credit", refund); err != nil {
				return nil, err
			}
		}
		if mode == "waive" {
			if err := billing.WaiveBalance(c, x, s, folio, b.S("reason"), review.Balance); err != nil {
				return nil, err
			}
		}
		if !keepOpen {
			review, err = readCheckout(c, x, s, b.S("id"))
			if err != nil {
				return nil, err
			}
		}
	}
	if !review.settled && !keepOpen {
		return nil, httpx.Conflict("The account is not settled. Refresh the balance. No checkout payment was saved.")
	}
	var e error
	_, e = x.Exec(c, sqlPostCheckOutUpdate, t, h, b.S("id"), day, s.User.ID)
	if e != nil {
		return nil, e
	}
	if !keepOpen {
		_, e = x.Exec(c, sqlPostCheckOutUpdate2, t, h, b.S("id"))
		if e != nil {
			return nil, e
		}
	}
	_, e = x.Exec(c, sqlPostCheckOutUpdate3, t, h, room)
	if e != nil {
		return nil, e
	}
	_, e = x.Exec(c, sqlPostCheckOutInsert, t, h, room)
	return map[string]any{"ok": true, "after": after}, e
}
