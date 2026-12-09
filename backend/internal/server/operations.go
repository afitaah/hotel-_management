package server

import (
	"context"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/audit"
	"hms.local/backend/internal/billing"
	"hms.local/backend/internal/dashboard"
	"hms.local/backend/internal/guests"
	"hms.local/backend/internal/hotels"
	"hms.local/backend/internal/housekeeping"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/members"
	"hms.local/backend/internal/menus"
	"hms.local/backend/internal/modules"
	"hms.local/backend/internal/navigation"
	"hms.local/backend/internal/nightaudit"
	"hms.local/backend/internal/request"
	"hms.local/backend/internal/reservations"
	"hms.local/backend/internal/roles"
	"hms.local/backend/internal/rooms"
	"hms.local/backend/internal/settings"
)

type operation func(context.Context, pgx.Tx, access.Scope, string, request.Input) (any, error)
type endpoint struct {
	permission string
	run        operation
}

var endpoints = map[string]endpoint{
	"GET:context":       {"", navigation.GetContext},
	"GET:dashboard":     {"dashboard.view", dashboard.GetDashboard},
	"GET:rooms":            {"rooms.view", rooms.GetRooms},
	"GET:room-types":       {"rooms.view", rooms.GetRoomTypes},
	"POST:room-types":      {"rooms.manage", rooms.PostRoomTypes},
	"POST:rooms":           {"rooms.manage", rooms.PostRooms},
	"GET:rates":            {"rooms.view", rooms.GetRates},
	"POST:rates":           {"rooms.manage", rooms.PostRates},
	"GET:available-rooms":  {"rooms.view", rooms.GetAvailableRooms},
	"GET:guests":           {"guests.view", guests.GetGuests},
	"POST:guests":          {"guests.create", guests.PostGuests},
	"GET:reservations":     {"reservations.view", reservations.GetReservations},
	"POST:reservations":    {"reservations.create", reservations.PostReservations},
	"POST:cancel":          {"reservations.cancel", reservations.PostCancel},
	"POST:no-show":         {"reservations.cancel", reservations.PostCancel},
	"POST:check-in":        {"stays.check_in", reservations.PostCheckIn},
	"POST:check-out":       {"stays.check_out", reservations.PostCheckOut},
	"GET:folios":           {"folios.view", billing.GetFolios},
	"GET:folio-entries":    {"folios.view", billing.GetFolioEntries},
	"POST:charge":          {"folios.charge", billing.PostCharge},
	"POST:payment":         {"payments.collect", billing.PostCharge},
	"POST:reverse":         {"folios.reverse", billing.PostReverse},
	"POST:refund-credit":   {"payments.collect", billing.PostRefundCredit},
	"POST:room-ready":   {"rooms.manage", housekeeping.PostRoomReady},
	"GET:housekeeping":  {"housekeeping.view", housekeeping.GetHousekeeping},
	"GET:staff":         {"housekeeping.view", housekeeping.GetStaff},
	"POST:housekeeping": {"housekeeping.manage", housekeeping.PostHousekeeping},
	"GET:night-audit":   {"audit.close", nightaudit.GetNightAudit},
	"POST:night-audit":  {"audit.close", nightaudit.PostNightAudit},
	"GET:audit":         {"audit.view", audit.GetAudit},
	"GET:settings":      {"admin.manage", settings.GetSettings},
	"POST:menu":         {"admin.manage", menus.PostMenu},
	"POST:module":       {"admin.manage", modules.PostModule},
	"POST:role":         {"admin.manage", roles.PostRole},
	"POST:assignment":   {"admin.manage", roles.PostAssignment},
	"POST:revoke":       {"admin.manage", roles.PostRevoke},
	"POST:member":       {"admin.manage", members.PostMember},
	"POST:hotel":        {"admin.manage", hotels.PostHotel},
}

func dispatch(c context.Context, x pgx.Tx, s access.Scope, method, op string, b request.Input) (any, error) {
	e, ok := endpoints[method+":"+op]
	if !ok {
		return nil, httpx.Problem{Code: 404, Message: "Unknown operation."}
	}
	if e.permission != "" {
		if err := access.Require(s, e.permission); err != nil {
			return nil, err
		}
	}
	return e.run(c, x, s, op, b)
}
