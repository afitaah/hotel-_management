package platform

import (
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/audit"
	"hms.local/backend/internal/auth"
	"hms.local/backend/internal/config"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/modules"
	"hms.local/backend/internal/request"
	"hms.local/backend/internal/subscriptions"
)

type Service struct {
	Deployment config.Deployment
	DB         *pgxpool.Pool
	Auth       *auth.Service
}

func (a *Service) Handle(w http.ResponseWriter, r *http.Request) {
	c := r.Context()
	op := r.PathValue("op")
	event := audit.Event{Mode: "platform", Action: op}
	u, loginHash, e := a.Auth.IdentitySession(r)
	if e != nil {
		audit.LogDenied(c, e, event)
		httpx.Fail(w, e)
		return
	}
	event.Actor = u.ID
	if !u.Platform {
		// Consume small posted forms before closing the connection so Windows
		// clients receive the 403 even when they send headers and body separately.
		if r.ContentLength > 0 && r.ContentLength <= 4096 && r.Header.Get("Expect") == "" {
			_, _ = io.CopyN(io.Discard, r.Body, r.ContentLength)
		}
		e = httpx.Denied()
		audit.LogDenied(c, e, event)
		httpx.Fail(w, e)
		return
	}
	b, e := request.Body(w, r)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	var opts pgx.TxOptions
	if op == "revenue" || op == "subscriptions" || (op == "invoices" && r.Method == "GET") {
		w.Header().Set("Cache-Control", "private, no-store")
		opts = pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}
	}
	x, e := a.DB.BeginTx(c, opts)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	defer x.Rollback(c)
	var v any
	action := r.Method + ":" + op
	var limit string
	if e = x.QueryRow(c, "SELECT coalesce(platform_country,'') FROM users WHERE id=$1 AND platform_admin AND active", u.ID).Scan(&limit); e != nil {
		httpx.Fail(w, e)
		return
	}
	country := a.Deployment.Country
	if limit != "" && limit != country {
		httpx.Fail(w, httpx.Denied())
		return
	}
	e = checkCountry(c, x, action, b, country)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	switch action {
	case "GET:invoices", "POST:invoices", "GET:subscriptions", "POST:billing-access", "POST:subscription-plan", "POST:agreement", "POST:stop-agreement", "POST:subscription-draft", "POST:subscription-quote":
		ready, err := subscriptions.Ready(c, x)
		if err != nil {
			httpx.Fail(w, err)
			return
		}
		if !ready {
			httpx.Fail(w, httpx.Denied())
			return
		}
	}
	switch action {
	case "GET:invoices", "POST:invoices":
		w.Header().Set("Cache-Control", "private, no-store")
		caps, err := access.LoadPlatformCapabilities(c, x, u.ID)
		if err != nil {
			e = err
			break
		}
		if !caps[subscriptions.ViewInvoices] || r.Header.Get("X-Management-Session") != "" {
			e = httpx.Denied()
			break
		}
		if r.Method == "POST" {
			v, e = subscriptions.PostInvoice(c, x, u.ID, country, caps, b)
			break
		}
		settings, err := subscriptions.Settings(c, x)
		if err != nil {
			e = err
			break
		}
		items, err := tenantSummaries(c, x, country, true, subscriptions.InvoiceSummary, "", caps[access.CapHotelSalesView], true)
		e = err
		v = map[string]any{"businesses": items, "settings": settings, "issue": caps[subscriptions.Issue],
			"collect": caps[subscriptions.Collect], "approve": caps[subscriptions.Approve], "operator": u.ID}
	case "GET:subscriptions", "POST:billing-access", "POST:subscription-plan", "POST:agreement", "POST:stop-agreement", "POST:subscription-draft", "POST:subscription-quote":
		w.Header().Set("Cache-Control", "private, no-store")
		caps, err := access.LoadPlatformCapabilities(c, x, u.ID)
		if err != nil {
			e = err
			break
		}
		if !caps[access.CapSubscriptionsManage] || r.Header.Get("X-Management-Session") != "" {
			e = httpx.Denied()
			break
		}
		if r.Method == http.MethodGet {
			plans, err := subscriptions.Plans(c, x, country)
			if err != nil {
				e = err
				break
			}
			items, err := tenantSummaries(c, x, country, true, subscriptions.Summary, country)
			e = err
			v = map[string]any{"plans": plans, "businesses": items, "sales": caps[access.CapHotelSalesView]}
		} else {
			v, e = subscriptions.Save(c, x, country, u.ID, op, b, caps[access.CapHotelSalesView])
		}
	case "GET:tenants", "GET:overview":
		local, err := a.defaults(c, x)
		if err != nil {
			e = err
			break
		}
		v, e = overview(c, x, u.ID, local, op == "tenants")
	case "GET:revenue":
		caps, err := access.LoadPlatformCapabilities(c, x, u.ID)
		if err != nil {
			e = err
			break
		}
		if !caps[access.CapHotelSalesView] {
			e = httpx.Denied()
			break
		}
		month, err := time.Parse("2006-01", b.S("month"))
		if err != nil || month.Year() < 1 {
			e = httpx.Bad("Choose a valid month.")
			break
		}
		var cutoff time.Time
		if e = x.QueryRow(c, "SELECT transaction_timestamp()").Scan(&cutoff); e != nil {
			break
		}
		rows, err := tenantSummaries(c, x, country, true, sqlRevenue, month)
		e = err
		v = map[string]any{"businesses": rows, "as_of": cutoff.UTC(), "month": month.Format("2006-01")}
	case "GET:activity":
		caps, err := access.LoadPlatformCapabilities(c, x, u.ID)
		if err != nil {
			e = err
			break
		}
		if !caps[access.CapAuditView] {
			e = httpx.Denied()
			break
		}
		id := b.S("id")
		if id == "" {
			e = httpx.Bad("Choose a business.")
			break
		}
		if e = database.SetTenant(c, x, id); e != nil {
			break
		}
		v, e = database.List(c, x, `SELECT l.id,l.created_at,u.name actor,l.action,l.target,l.reason,l.result
            FROM audit_logs l JOIN users u ON u.id=l.user_id WHERE l.tenant_id=$1 AND l.mode IN ('platform','platform_management')
            ORDER BY l.created_at DESC,l.id DESC LIMIT 100`, id)
	case "GET:module-registry", "POST:module-registry":
		caps, err := access.LoadPlatformCapabilities(c, x, u.ID)
		if err != nil {
			e = err
			break
		}
		canManage := limit == "" && caps[access.CapTenantsManage]
		if r.Method == http.MethodGet {
			rows, err := modules.ListRegistry(c, x)
			v, e = map[string]any{"modules": rows, "can_manage": canManage}, err
			break
		}
		if !canManage {
			e = httpx.Denied()
			break
		}
		v, e = modules.UpdateRegistry(c, x, b)
	case "POST:business-detail":
		id := b.S("id")
		if id == "" {
			e = httpx.Bad("Business id required.")
			break
		}
		tenant, err := database.Object(c, x, sqlBusinessSelect, id)
		if err != nil {
			e = err
			break
		}
		if len(tenant) == 0 || string(tenant) == "null" {
			e = httpx.Problem{Code: 404, Message: "Business not found."}
			break
		}
		// Hotels are RLS-protected; set tenant context for the read.
		if e = database.SetTenant(c, x, id); e != nil {
			break
		}
		hotels, err := database.List(c, x, sqlBusinessHotels, id)
		if err != nil {
			e = err
			break
		}
		mods, err := database.List(c, x, sqlBusinessModules, id)
		if err != nil {
			e = err
			break
		}
		caps, err := access.LoadPlatformCapabilities(c, x, u.ID)
		if err != nil {
			e = err
			break
		}
		v = map[string]any{"tenant": tenant, "hotels": hotels, "modules": mods, "can_manage_entitlements": caps[access.CapTenantsManage]}
	case "POST:enter-workspace":
		tenantID := b.S("tenant_id")
		hotelID := b.S("hotel_id")
		reason := strings.TrimSpace(b.S("reason"))
		if tenantID == "" || hotelID == "" {
			e = httpx.Bad("Tenant and hotel are required.")
			break
		}
		if len(reason) < 3 {
			e = httpx.Bad("Provide a short reason for entering management mode.")
			break
		}
		caps, capErr := access.LoadPlatformCapabilities(c, x, u.ID)
		if capErr != nil {
			e = capErr
			break
		}
		if !caps[access.CapTenantWorkspaceEnter] {
			e = httpx.Problem{Code: 403, Message: "Platform capability tenant_workspace.enter is required."}
			break
		}
		if !caps[access.CapTenantConfigManage] && !caps[access.CapTenantOperationsManage] &&
			!caps[access.CapAccessDelegate] && !caps[access.CapAuditView] {
			e = httpx.Problem{Code: 403, Message: "No Manage Business capabilities are granted for this administrator."}
			break
		}
		if e = database.SetTenant(c, x, tenantID); e != nil {
			break
		}
		var tID, tName, hID, hName string
		var tActive, hActive bool
		e = x.QueryRow(c, sqlEnterTarget, tenantID, hotelID).Scan(&tID, &tName, &tActive, &hID, &hName, &hActive)
		if e != nil {
			e = httpx.Bad("Business or hotel was not found.")
			break
		}
		event.Tenant, event.Hotel, event.Mode = tID, hID, access.ModePlatformManagement
		if !tActive {
			e = httpx.Problem{Code: 403, Message: "Suspended businesses cannot be entered through management mode."}
			break
		}
		_ = hActive // Inactive hotels remain enterable for reactivation.
		raw, err := authToken()
		if err != nil {
			e = err
			break
		}
		var sessionID string
		var expires time.Time
		e = x.QueryRow(c, sqlManagementInsert, auth.TokenHash(raw), u.ID, loginHash, tID, hID, reason).Scan(&sessionID, &expires)
		if e != nil {
			break
		}
		event.Action, event.Target, event.Reason = "management.enter", tName+" / "+hName, reason
		event.Detail = map[string]any{
			"management_session_id": sessionID,
			"after":                 map[string]any{"status": "open", "expires_at": expires},
		}
		capList := make([]string, 0, len(caps))
		for code := range caps {
			capList = append(capList, code)
		}
		v = map[string]any{
			"ok":                 true,
			"management_token":   raw,
			"management_session": sessionID,
			"mode":               "platform_management",
			"actor":              map[string]any{"id": u.ID, "name": u.Name},
			"tenant_id":          tID,
			"tenant_name":        tName,
			"hotel_id":           hID,
			"hotel_name":         hName,
			"reason":             reason,
			"expires_at":         expires.UTC().Format(time.RFC3339),
			"capabilities":       capList,
		}
	case "POST:exit-workspace":
		token := b.S("management_token")
		if token == "" {
			e = httpx.Bad("Management session required.")
			break
		}
		var sessionID, tenantID, hotelID, reason string
		e = x.QueryRow(c, sqlManagementRevoke, auth.TokenHash(token), u.ID, loginHash).Scan(&sessionID, &tenantID, &hotelID, &reason)
		if e != nil {
			e = httpx.Problem{Code: 403, Message: "Management session is invalid or already closed."}
			break
		}
		if e = database.SetTenant(c, x, tenantID); e != nil {
			break
		}
		event.Tenant, event.Hotel, event.Mode = tenantID, hotelID, access.ModePlatformManagement
		event.Action, event.Target, event.Reason = "management.exit", sessionID, reason
		event.Detail = map[string]any{
			"management_session_id": sessionID,
			"before":                map[string]any{"status": "open"},
			"after":                 map[string]any{"status": "closed"},
		}
		v = map[string]any{"ok": true}
	case "POST:branches":
		caps, err := access.LoadPlatformCapabilities(c, x, u.ID)
		if err != nil {
			e = err
			break
		}
		if !caps[access.CapTenantsManage] || r.Header.Get("X-Management-Session") != "" {
			e = httpx.Denied()
			break
		}
		v, e = createBranch(c, x, country, b, &event)
	case "POST:tenants":
		caps, capErr := access.LoadPlatformCapabilities(c, x, u.ID)
		if capErr != nil {
			e = capErr
			break
		}
		if !caps[access.CapTenantsManage] {
			e = httpx.Problem{Code: 403, Message: "Platform capability tenants.manage is required."}
			break
		}
		if e = auth.ValidateUser(b); e != nil {
			break
		}
		if b.S("tenant_name") == "" || b.S("code") == "" || b.S("hotel_name") == "" {
			e = httpx.Bad("Tenant name, code and first hotel name required.")
			break
		}
		var t, id, role, hotelID string
		code := strings.ToUpper(b.S("code"))
		smoke := strings.HasPrefix(code, "SMOKE_")
		// Keep the reviewed default stable until the new business is committed.
		if _, e = x.Exec(c, "SELECT pg_advisory_xact_lock_shared(7241, hashtext($1))", country); e != nil {
			break
		}
		local, err := a.defaults(c, x)
		if err != nil {
			e = err
			break
		}
		currency, zone := local.Currency, local.Zone
		if local.Revision > 0 && b.N("defaults_revision") != strconv.Itoa(local.Revision) {
			e = httpx.Conflict("Billing settings changed. Close registration, refresh and review the new default.")
			break
		}
		if (b.S("currency") != "" && b.S("currency") != currency) || (b.S("timezone") != "" && b.S("timezone") != zone) {
			e = httpx.Bad("Use the configured currency and time zone.")
			break
		}
		tax := b.N("tax_rate")
		if !request.ValidTaxRate(tax) {
			e = httpx.Bad("Enter a tax percentage from 0 to 100 with up to two decimals.")
			break
		}
		// Serialize first registration if two servers were pointed at an empty database.
		if _, e = x.Exec(c, "LOCK TABLE tenants IN SHARE ROW EXCLUSIVE MODE"); e != nil {
			break
		}
		var mismatch bool
		if e = x.QueryRow(c, "SELECT EXISTS(SELECT 1 FROM tenants WHERE country<>$1)", country).Scan(&mismatch); e != nil {
			break
		}
		if mismatch {
			e = httpx.Denied()
			break
		}
		e = x.QueryRow(c, sqlHandleInsert, code, b.S("tenant_name"), smoke, currency, zone, country).Scan(&t)
		if e != nil {
			break
		}
		if e = database.SetTenant(c, x, t); e != nil {
			break
		}
		e = x.QueryRow(c, sqlHandleInsert2, strings.ToLower(b.S("email")), b.S("name"), b.S("password")).Scan(&id)
		if e != nil {
			break
		}
		_, e = x.Exec(c, sqlHandleInsert3, t, id)
		if e != nil {
			break
		}
		e = x.QueryRow(c, sqlHandleInsert4, t, b.S("hotel_name"), tax).Scan(&hotelID)
		if e != nil {
			break
		}
		if e = modules.LockRegistry(c, x); e != nil {
			break
		}
		_, e = x.Exec(c, sqlHandleInsert5, t)
		if e != nil {
			break
		}
		e = x.QueryRow(c, sqlHandleInsert6, t).Scan(&role)
		if e != nil {
			break
		}
		for _, perm := range access.MonitoringDefaultPermissions {
			if _, e = x.Exec(c, sqlHandleInsert7, t, role, perm); e != nil {
				break
			}
		}
		if e != nil {
			break
		}
		_, e = x.Exec(c, sqlSeedStaffTemplates, t)
		if e != nil {
			break
		}
		_, e = x.Exec(c, sqlSeedStaffTemplatePerms, t)
		if e != nil {
			break
		}
		v, e = database.Exec(c, x, sqlHandleInsert8, t, id, role)
		if e == nil {
			e = addOwnerTasks(c, x, caps, b, t, hotelID, id)
		}
		if e == nil {
			level := b.S("billing_level")
			if level != "" && level != "hidden" {
				ready, err := subscriptions.Ready(c, x)
				if err != nil {
					e = err
					break
				}
				if !ready || !caps[access.CapSubscriptionsManage] || smoke || (level != "view" && level != "manager") || !b.B("confirm_billing") {
					e = httpx.Denied()
					break
				}
				_, e = x.Exec(c, `INSERT INTO billing_access_events(tenant_id,hotel_id,user_id,level,actor,reason)
                VALUES($1,$2,$3,$4,$5,'Confirmed during registration')`, t, hotelID, id, level, u.ID)
			}
			v = map[string]any{"ok": true, "id": t, "hotel_id": hotelID}
		}
		if e == nil {
			event.Tenant, event.Hotel = t, hotelID
			event.Action, event.Target = "tenant.create", b.S("tenant_name")
			event.Detail = map[string]any{
				"after": map[string]any{"name": b.S("tenant_name"), "code": code, "owner_id": id, "owner_tasks": b.A("owner_tasks"), "country": country, "tax_rate": tax, "currency": currency, "timezone": zone, "hotel_id": hotelID, "active": true},
			}
		}
	case "POST:status":
		caps, capErr := access.LoadPlatformCapabilities(c, x, u.ID)
		if capErr != nil {
			e = capErr
			break
		}
		if !caps[access.CapTenantsManage] {
			e = httpx.Problem{Code: 403, Message: "Platform capability tenants.manage is required."}
			break
		}
		tenantID, active := b.S("id"), b.B("active")
		var name string
		var wasActive bool
		e = x.QueryRow(c, sqlTenantStatusBefore, tenantID).Scan(&name, &wasActive)
		if e != nil {
			break
		}
		if e = database.SetTenant(c, x, tenantID); e != nil {
			break
		}
		v, e = database.Exec(c, x, sqlHandleUpdate, tenantID, active)
		event.Tenant, event.Action, event.Target, event.Reason = tenantID, "tenant.status", name, b.S("reason")
		event.Detail = map[string]any{
			"before": map[string]any{"active": wasActive},
			"after":  map[string]any{"active": active},
		}
	case "POST:entitle-module":
		caps, capErr := access.LoadPlatformCapabilities(c, x, u.ID)
		if capErr != nil {
			e = capErr
			break
		}
		if !caps[access.CapTenantsManage] {
			e = httpx.Problem{Code: 403, Message: "Platform capability tenants.manage is required."}
			break
		}
		tenantID := b.S("tenant_id")
		code := strings.TrimSpace(b.S("code"))
		entitled := b.B("entitled")
		if tenantID == "" || code == "" {
			e = httpx.Bad("Business and module code are required.")
			break
		}
		if e = modules.LockRegistry(c, x); e != nil {
			break
		}
		var title string
		var core, ready bool
		e = x.QueryRow(c, sqlModuleRegistry, code).Scan(&code, &title, &core, &ready)
		if e != nil {
			e = httpx.Bad("Unknown module.")
			break
		}
		if core && !entitled {
			e = httpx.Bad("Core modules remain entitled.")
			break
		}
		if !ready && !core && entitled {
			e = httpx.Bad("Planned modules cannot be entitled until they are ready.")
			break
		}
		if e = database.SetTenant(c, x, tenantID); e != nil {
			break
		}
		var wasEnabled, wasEntitled bool
		e = x.QueryRow(c, sqlModuleBefore, tenantID, code).Scan(&wasEnabled, &wasEntitled)
		if e != nil {
			break
		}
		if !entitled && wasEnabled {
			if e = modules.AssertSafeToDeactivate(c, x, tenantID, code); e != nil {
				break
			}
		}
		var enabled bool
		e = x.QueryRow(c, sqlEntitleModule, tenantID, code, entitled).Scan(&enabled, &entitled)
		if errors.Is(e, pgx.ErrNoRows) {
			e = httpx.Conflict("This module is unavailable for entitlements.")
		}
		v = map[string]bool{"ok": true}
		event.Tenant, event.Action, event.Target, event.Reason = tenantID, "module.entitle", code, b.S("reason")
		event.Detail = map[string]any{
			"before": map[string]any{"enabled": wasEnabled, "entitled": wasEntitled},
			"after":  map[string]any{"enabled": enabled, "entitled": entitled},
		}
	default:
		e = httpx.Problem{Code: 404, Message: "Unknown platform operation."}
	}
	if e == nil && event.Tenant != "" {
		e = audit.Write(c, x, event)
	}
	if e == nil {
		e = x.Commit(c)
	}
	if e != nil {
		audit.LogDenied(c, e, event)
		httpx.Fail(w, e)
		return
	}
	if r.Method == http.MethodPost && op == "module-registry" {
		change, _ := v.(map[string]any)
		slog.InfoContext(c, "module registry updated", "request_id", request.ID(c), "actor_id", u.ID,
			"mode", event.Mode, "module_code", change["code"], "result", "success",
			"before", change["before"], "after", change["after"])
	}
	httpx.Reply(w, 200, v)
}

func authToken() (string, error) {
	// Reuse auth package token generation via temporary session helper surface.
	return auth.NewToken()
}
