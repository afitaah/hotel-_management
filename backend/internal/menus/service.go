package menus

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"
	"golang.org/x/text/language"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func PostMenu(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	if !access.PermissionTenantWide(s, "menus.manage") {
		return nil, httpx.Bad("Business-wide menus.manage is required to change navigation.")
	}
	code := strings.TrimSpace(b.S("code"))
	title := strings.TrimSpace(b.S("title"))
	if code == "" {
		return nil, httpx.Bad("Menu code is required.")
	}
	if title == "" {
		return nil, httpx.Bad("Menu title required.")
	}
	if err := database.LockTenant(c, x, t); err != nil {
		return nil, err
	}
	var route, effectiveParent string
	e := x.QueryRow(c, sqlMenuMeta, t, code).Scan(&route, &effectiveParent)
	if errors.Is(e, pgx.ErrNoRows) {
		return nil, httpx.Bad("Unknown menu item.")
	}
	if e != nil {
		return nil, e
	}
	if code == "ADMIN" && !b.B("visible") {
		return nil, httpx.Bad("Administration navigation cannot be hidden.")
	}
	// Tenant cannot invent routes; route stays on the global registry.
	if r := strings.TrimSpace(b.S("route")); r != "" && r != route {
		return nil, httpx.Bad("Menu routes are fixed by the platform registry.")
	}
	var parentOverridden *bool
	parent := b.S("parent_code")
	if _, supplied := b["parent_code"]; supplied {
		override := parent != "" && parent != "REGISTRY_DEFAULT"
		parentOverridden = &override
		if !override || parent == "TOP_LEVEL" {
			parent = ""
		}
		if parent != "" {
			if code == "ADMIN" {
				return nil, httpx.Bad("Administration must stay at the top level.")
			}
			if parent == code || route == "" {
				return nil, httpx.Bad("Menu groups must stay at the top level.")
			}
			if err := assertValidParent(c, x, t, parent); err != nil {
				return nil, err
			}
		}
	}
	var icon *string
	if _, supplied := b["icon"]; supplied {
		value := b.S("icon")
		if value == "REGISTRY_DEFAULT" {
			value = ""
		}
		if value != "" {
			var exists bool
			if err := x.QueryRow(c, sqlMenuIconExists, value).Scan(&exists); err != nil {
				return nil, err
			}
			if !exists {
				return nil, httpx.Bad("Choose an icon from the menu registry.")
			}
		}
		icon = &value
	}
	translations, err := parseTranslations(b["translations"])
	if err != nil {
		return nil, err
	}
	before, err := database.Object(c, x, sqlMenuSnapshot, t, code)
	if err != nil {
		return nil, err
	}
	if _, err := database.Exec(c, x, sqlPostMenuInsert, t, code, title, b.N("sort_order"), b.B("visible"), parent, parentOverridden, icon, translations); err != nil {
		return nil, err
	}
	after, err := database.Object(c, x, sqlMenuSnapshot, t, code)
	if err != nil {
		return nil, err
	}
	return map[string]any{"ok": true, "before": before, "after": after}, nil
}

// assertValidParent restricts parents to top-level groups so the one-level sidebar can render them.
func assertValidParent(c context.Context, x pgx.Tx, tenant, parent string) error {
	var route, effectiveParent string
	e := x.QueryRow(c, sqlMenuMeta, tenant, parent).Scan(&route, &effectiveParent)
	if errors.Is(e, pgx.ErrNoRows) {
		return httpx.Bad("Unknown parent menu.")
	}
	if e != nil {
		return e
	}
	if route != "" || effectiveParent != "" {
		return httpx.Bad("Only top-level menu groups can be parents.")
	}
	return nil
}

func parseTranslations(raw json.RawMessage) (*string, error) {
	if len(raw) == 0 {
		return nil, nil
	}
	var entries []struct {
		Locale string `json:"locale"`
		Title  string `json:"title"`
	}
	if err := json.Unmarshal(raw, &entries); err != nil {
		return nil, httpx.Bad("Provide a language tag and translated title for each translation.")
	}
	titles := map[string]string{}
	for _, entry := range entries {
		locale, err := language.Parse(strings.TrimSpace(entry.Locale))
		title := strings.TrimSpace(entry.Title)
		if err != nil || locale == language.Und || title == "" {
			return nil, httpx.Bad("Each translation needs a valid language tag and a title.")
		}
		key := locale.String()
		if _, exists := titles[key]; exists {
			return nil, httpx.Bad("Add one translation per language tag.")
		}
		titles[key] = title
	}
	encoded, err := json.Marshal(titles)
	value := string(encoded)
	return &value, err
}
