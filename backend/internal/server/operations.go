package server

import (
	"context"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/audit"
	"hms.local/backend/internal/billing"
	"hms.local/backend/internal/dashboard"
	"hms.local/backend/internal/expenses"
	"hms.local/backend/internal/grants"
	"hms.local/backend/internal/guests"
	"hms.local/backend/internal/hotels"
	"hms.local/backend/internal/housekeeping"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/laundry"
	"hms.local/backend/internal/members"
	"hms.local/backend/internal/menus"
	"hms.local/backend/internal/modules"
	"hms.local/backend/internal/navigation"
	"hms.local/backend/internal/nightaudit"
	"hms.local/backend/internal/rates"
	"hms.local/backend/internal/request"
	"hms.local/backend/internal/reservations"
	"hms.local/backend/internal/roles"
	"hms.local/backend/internal/rooms"
	"hms.local/backend/internal/settings"
	"hms.local/backend/internal/subscriptions"
)

type operation func(context.Context, pgx.Tx, access.Scope, string, request.Input) (any, error)
type endpoint struct {
	permission string
	anyOf      []string
	run        operation
}

var endpoints = map[string]endpoint{
	"GET:expenses":          {permission: "expenses.view", run: expenses.List},
	"GET:expense-receipt":   {permission: "expenses.view", run: expenses.Receipt},
	"POST:expenses":         {permission: "expenses.create", run: expenses.Record},
	"POST:expense-category": {permission: "expenses.create", run: expenses.Category},
	"POST:expense-update":   {permission: "expenses.view", run: expenses.Record},
	"POST:expense-rename":   {permission: "expenses.view", run: expenses.Rename},
	"POST:expense-void":     {permission: "expenses.void", run: expenses.Void},
	"POST:owner-contact":    {permission: "dashboard.view", run: subscriptions.Owner},
	"GET:owner-terms":       {permission: "dashboard.view", run: subscriptions.Owner},
	"GET:owner-invoices":    {permission: "dashboard.view", run: subscriptions.Owner},
	"POST:owner-dispute":    {permission: "dashboard.view", run: subscriptions.Owner},
	"GET:context":           {run: navigation.GetContext},
	"GET:reports":           {permission: "dashboard.view", run: dashboard.GetReport},
	"GET:dashboard":         {permission: "dashboard.view", run: dashboard.GetDashboard},
	"GET:room-calendar":     {permission: "rooms.view", run: rooms.Calendar},
	"GET:rooms":             {permission: "rooms.view", run: rooms.GetRooms},
	"GET:room-types": {anyOf: []string{
		"room_types.view", "rooms.view", "rates.view", "rates.update",
	}, run: rooms.GetRoomTypes},
	"POST:room-types": {anyOf: []string{
		"room_types.create", "room_types.update", "room_types.deactivate",
	}, run: rooms.PostRoomTypes},
	"POST:rooms": {anyOf: []string{
		"rooms.create", "rooms.update", "rooms.deactivate",
	}, run: rooms.PostRooms},
	"GET:rates":                   {anyOf: []string{"rates.view", "rooms.view"}, run: rates.GetRates},
	"POST:rates":                  {anyOf: []string{"rates.update", "rates.create"}, run: rates.PostRates},
	"POST:rates-retire":           {permission: "rates.update", run: rates.PostRatesRetire},
	"GET:rate-history":            {anyOf: []string{"rates.view", "rooms.view"}, run: rates.GetRateHistory},
	"GET:rate-imports":            {anyOf: []string{"rates.view", "rates.import"}, run: rates.GetRateImports},
	"GET:rates-template":          {permission: "rates.import", run: rates.GetRatesTemplate},
	"GET:rates-import-errors":     {permission: "rates.import", run: rates.GetRatesImportErrors},
	"POST:rates-import-preview":   {permission: "rates.import", run: rates.PostRatesImportPreview},
	"POST:rates-import-commit":    {permission: "rates.import", run: rates.PostRatesImportCommit},
	"GET:laundry-services":        {permission: "laundry.view", run: laundry.GetServices},
	"POST:laundry-services":       {permission: "laundry.create", run: laundry.CreateService},
	"POST:laundry-service-update": {permission: "laundry.update", run: laundry.UpdateService},
	"POST:laundry-service-status": {permission: "laundry.deactivate", run: laundry.SetServiceStatus},
	"GET:available-rooms":         {permission: "rooms.view", run: rooms.GetAvailableRooms},
	"GET:guests":                  {permission: "guests.view", run: guests.GetGuests},
	"POST:guests":                 {permission: "guests.create", run: guests.PostGuests},
	"GET:reservations":            {permission: "reservations.view", run: reservations.GetReservations},
	"POST:reservations":           {permission: "reservations.create", run: reservations.PostReservations},
	"POST:cancel":                 {permission: "reservations.cancel", run: reservations.PostCancel},
	"POST:no-show":                {permission: "reservations.cancel", run: reservations.PostCancel},
	"GET:stay-history":            {permission: "reservations.view", run: reservations.StayHistory},
	"POST:stay-type":              {permission: "stays.extend", run: reservations.ChangeStayType},
	"GET:extension-quote":         {permission: "stays.extend", run: reservations.Extension},
	"POST:extend-stay":            {permission: "stays.extend", run: reservations.Extension},
	"POST:check-in":               {permission: "stays.check_in", run: reservations.PostCheckIn},
	"GET:checkout-review":         {permission: "folios.view", run: reservations.GetCheckoutReview},
	"POST:check-out":              {permission: "stays.check_out", run: reservations.PostCheckOut},
	"GET:folios":                  {permission: "folios.view", run: billing.GetFolios},
	"GET:folio-entries":           {permission: "folios.view", run: billing.GetFolioEntries},
	"POST:charge":                 {permission: "folios.charge", run: billing.PostCharge},
	"POST:payment":                {permission: "payments.collect", run: billing.PostCharge},
	"POST:reverse":                {permission: "folios.reverse", run: billing.PostReverse},
	"POST:refund-credit":          {permission: "payments.refund", run: billing.PostRefundCredit},
	"POST:room-ready":             {permission: "rooms.ready", run: housekeeping.PostRoomReady},
	"GET:housekeeping":            {permission: "housekeeping.view", run: housekeeping.GetHousekeeping},
	"GET:staff":                   {permission: "housekeeping.view", run: housekeeping.GetStaff},
	"POST:housekeeping":           {anyOf: []string{"housekeeping.manage", "housekeeping.assign", "housekeeping.assigned"}, run: housekeeping.PostHousekeeping},
	"GET:empty-days":              {permission: "night_audit.close", run: nightaudit.EmptyDays},
	"POST:close-empty-days":       {permission: "night_audit.close", run: nightaudit.EmptyDays},
	"GET:night-audit":             {permission: "night_audit.view", run: nightaudit.GetNightAudit},
	"POST:night-audit":            {permission: "night_audit.close", run: nightaudit.PostNightAudit},
	"GET:audit":                   {permission: "audit.view", run: audit.GetAudit},
	"POST:staff-member":           {permission: "staff.manage", run: members.SaveStaff},
	"GET:staff-preview":           {permission: "staff.manage", run: grants.GetUserAccess},
	"POST:staff-role":             {permission: "roles.create", run: members.CreateStaffRole},
	"GET:settings":                {anyOf: access.SettingsViewPermissions, run: settings.GetSettings},
	"POST:menu":                   {permission: "menus.manage", run: menus.PostMenu},
	"POST:branch-module":          {permission: "modules.manage", run: modules.PostModule},
	"POST:module":                 {permission: "modules.manage", run: modules.PostModule},
	"POST:role":                   {anyOf: []string{"roles.create", "roles.update"}, run: roles.PostRole},
	"POST:team-roles":             {anyOf: []string{"roles.assign", "roles.revoke"}, run: roles.PostTeamRoles},
	"POST:role-access":            {anyOf: []string{"roles.update", "roles.assign", "roles.revoke"}, run: roles.PostAccess},
	"POST:assignment":             {permission: "roles.assign", run: roles.PostAssignment},
	"POST:revoke":                 {permission: "roles.revoke", run: roles.PostRevoke},
	"GET:user-access":             {anyOf: []string{"members.view", "roles.view", "roles.assign", "roles.revoke", "admin.manage"}, run: grants.GetUserAccess},
	"POST:user-grant":             {permission: "roles.assign", run: grants.PostUserGrant},
	"POST:user-grant-revoke":      {permission: "roles.revoke", run: grants.PostUserGrantRevoke},
	"POST:user-grant-reset":       {permission: "roles.revoke", run: grants.PostUserGrantReset},
	"POST:user-delegation":        {permission: "roles.assign", run: grants.PostDelegation},
	"POST:member":                 {anyOf: []string{"members.create", "members.update", "members.deactivate", "admin.manage"}, run: members.PostMember},
	"POST:hotel": {anyOf: []string{
		"hotels.update", "hotels.deactivate", "admin.manage",
	}, run: hotels.PostHotel},
}

func dispatch(c context.Context, x pgx.Tx, s access.Scope, method, op string, b request.Input) (any, error) {
	e, ok := endpoints[method+":"+op]
	if !ok {
		return nil, httpx.Problem{Code: 404, Message: "Unknown operation."}
	}
	switch op {
	case "role", "staff-role", "team-roles", "role-access", "assignment", "revoke", "user-access", "user-grant", "user-grant-revoke", "user-grant-reset", "user-delegation", "member", "menu", "module", "branch-module":
		if s.Mode != access.ModePlatformManagement || !access.ManagementOperationAllowed(method, op, s.ManagementCaps) {
			return nil, httpx.Denied()
		}
	}
	if len(e.anyOf) > 0 {
		if err := access.RequireAny(s, e.anyOf...); err != nil {
			return nil, err
		}
	} else if e.permission != "" {
		if err := access.Require(s, e.permission); err != nil {
			return nil, err
		}
	}
	return e.run(c, x, s, op, b)
}
