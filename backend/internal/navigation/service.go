package navigation

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"
	"golang.org/x/text/language"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/request"
	"hms.local/backend/internal/subscriptions"
)

func GetContext(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	h := s.Hotel
	ms, e := LoadMenus(c, x, t, h, s.LanguageHeader)
	if e != nil {
		return nil, e
	}
	filtered := FilterMenus(ms, s.Perm, s.Mode == access.ModePlatformManagement)
	info, e := database.Object(c, x, sqlGetContextSelect2, t, h)
	if e != nil {
		return nil, e
	}
	level, e := subscriptions.BillingLevel(c, x, s)
	out := map[string]any{"finance": access.Finance(s), "menus": filtered, "permissions": s.Perm, "info": info, "mode": s.Mode}
	out["owner_invoices"] = level != "hidden"
	out["billing_level"] = level
	if e == nil && level == "manager" {
		var count int
		e = x.QueryRow(c, subscriptions.OwnerReminderCount, t, h).Scan(&count)
		out["invoice_reminders"] = count
	}
	if s.Mode == access.ModePlatformManagement {
		// Index every authorized routed page from the registry load, not the
		// parent-filtered sidebar list (nested/orphaned parents must not hide pages).
		out["management_index"] = ManagementIndex(ms, s.Perm)
	}
	return out, e
}

func LoadMenus(c context.Context, x pgx.Tx, tenant, hotel, languageHeader string) ([]map[string]any, error) {
	raw, err := database.List(c, x, branchMenuSQL, tenant, hotel)
	if err != nil {
		return nil, err
	}
	var menus []map[string]any
	if err := json.Unmarshal(raw, &menus); err != nil {
		return nil, err
	}
	tags, _, _ := language.ParseAcceptLanguage(languageHeader)
	for _, menu := range menus {
		if title := translatedTitle(menu, tags); title != "" {
			menu["title"] = title
		}
	}
	return menus, nil
}

func translatedTitle(menu map[string]any, tags []language.Tag) string {
	translations, _ := menu["translations"].(map[string]any)
	for _, tag := range tags {
		for tag != language.Und {
			if title, ok := translations[tag.String()].(string); ok && title != "" {
				return title
			}
			tag = tag.Parent()
		}
	}
	return ""
}

func MenuPermitted(menu map[string]any, perm map[string]bool) bool {
	if menu["route"] == "/staff" {
		return false // Legacy shortcut. Staff management lives in Administration.
	}
	if menu["route"] == "/settings" {
		for _, code := range access.SettingsViewPermissions {
			if perm[code] {
				return true
			}
		}
		return false
	}
	code, _ := menu["permission_code"].(string)
	return code == "" || perm[code]
}

func moduleAvailable(menu map[string]any) bool {
	return menu["module_ready"] == true && menu["module_entitled"] == true && menu["module_enabled"] == true
}

// FilterMenus applies visibility and permission rules.
// Platform management mode keeps authorized registered routes discoverable even when the tenant hid them.
func FilterMenus(ms []map[string]any, perm map[string]bool, managementMode bool) []map[string]any {
	allowed := map[string]bool{}
	groups := map[string]bool{}
	for _, m := range ms {
		if moduleAvailable(m) && MenuPermitted(m, perm) && (managementMode || m["visible"] == true) {
			code := m["code"].(string)
			allowed[code] = true
			parent, _ := m["parent_code"].(string)
			route, _ := m["route"].(string)
			groups[code] = parent == "" && route == ""
		}
	}
	filtered := []map[string]any{}
	for _, m := range ms {
		if !allowed[m["code"].(string)] {
			continue
		}
		parent, _ := m["parent_code"].(string)
		if parent != "" && !groups[parent] {
			continue
		}
		filtered = append(filtered, m)
	}
	return filtered
}

// ManagementIndex lists authorized routed pages for platform staff when tenant nav is customized.
func ManagementIndex(menus []map[string]any, perm map[string]bool) []map[string]any {
	out := []map[string]any{}
	for _, m := range menus {
		route, _ := m["route"].(string)
		if route == "" {
			continue
		}
		if !moduleAvailable(m) || !MenuPermitted(m, perm) {
			continue
		}
		out = append(out, map[string]any{
			"code":  m["code"],
			"title": m["title"],
			"route": route,
			"icon":  m["icon"],
		})
	}
	return out
}
