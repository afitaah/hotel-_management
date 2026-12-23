package hotels

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func PostHotel(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	tax := b.N("tax_rate")
	if tax != "" && !request.ValidTaxRate(tax) {
		return nil, httpx.Bad("Enter a tax percentage from 0 to 100 with up to two decimals.")
	}
	if tax == "" {
		tax = "0"
	}
	t := s.Tenant
	id := b.S("id")
	if id != "" {
		if s.Mode == access.ModePlatformManagement && id != s.Hotel {
			return nil, httpx.Denied()
		}
		if _, ok := b["active"]; ok && !b.B("active") {
			// Serialize last-hotel and last-Owner checks with other tenant changes.
			if e := database.LockTenant(c, x, t); e != nil {
				return nil, e
			}
		}
		if e := database.LockHotel(c, x, t, id); e != nil {
			return nil, e
		}
		var beforeName, beforeTax string
		var beforeActive bool
		e := x.QueryRow(c, sqlHotelBefore, t, id).Scan(&beforeName, &beforeTax, &beforeActive)
		if errors.Is(e, pgx.ErrNoRows) {
			return nil, httpx.Bad("Hotel was not found.")
		}
		if e != nil {
			return nil, e
		}
		if _, ok := b["active"]; ok {
			if !access.Has(s, "hotels.deactivate") && !access.Has(s, "admin.manage") {
				return nil, httpx.Denied()
			}
			if !access.PermissionCoversHotel(s, "hotels.deactivate", id) && !access.PermissionCoversHotel(s, "admin.manage", id) {
				return nil, httpx.Denied()
			}
			active := b.B("active")
			if !active {
				var stays, future bool
				if e := x.QueryRow(c, sqlHotelHasActiveStays, t, id).Scan(&stays); e != nil {
					return nil, e
				}
				if stays {
					return nil, httpx.Conflict("Cannot deactivate a hotel with guests still checked in.")
				}
				if e := x.QueryRow(c, sqlHotelHasFutureBookings, t, id).Scan(&future); e != nil {
					return nil, e
				}
				if future {
					return nil, httpx.Conflict("Cannot deactivate a hotel with confirmed future bookings.")
				}
				var others int
				if e := x.QueryRow(c, sqlOtherActiveHotels, t, id).Scan(&others); e != nil {
					return nil, e
				}
				if others == 0 {
					return nil, httpx.Conflict("Cannot deactivate the last active hotel. Create or reactivate another property first.")
				}
				if err := access.KeepActiveOwner(c, x, t, access.OwnerRemoval{HotelID: id}); err != nil {
					return nil, err
				}
			}
			if _, e = database.Exec(c, x, sqlPostHotelActive, t, id, active); e != nil {
				return nil, e
			}
			return map[string]any{
				"ok":     true,
				"id":     id,
				"before": map[string]any{"name": beforeName, "tax_rate": beforeTax, "active": beforeActive},
				"after":  map[string]any{"name": beforeName, "tax_rate": beforeTax, "active": active},
			}, nil
		}
		changed := false
		afterName, afterTax := beforeName, beforeTax
		if b.S("name") != "" || b.N("tax_rate") != "" {
			if !access.Has(s, "hotels.update") && !access.Has(s, "admin.manage") {
				return nil, httpx.Denied()
			}
			if !access.PermissionCoversHotel(s, "hotels.update", id) && !access.PermissionCoversHotel(s, "admin.manage", id) {
				return nil, httpx.Denied()
			}
		}
		if b.S("name") != "" {
			if _, e = database.Exec(c, x, sqlPostHotelUpdate, t, id, b.S("name")); e != nil {
				return nil, e
			}
			afterName = b.S("name")
			changed = true
		}
		if b.N("tax_rate") != "" {
			if _, e = database.Exec(c, x, sqlPostHotelTax, t, id, b.N("tax_rate")); e != nil {
				return nil, e
			}
			afterTax = b.N("tax_rate")
			changed = true
		}
		if !changed {
			return nil, httpx.Bad("No hotel changes provided.")
		}
		return map[string]any{
			"ok":     true,
			"id":     id,
			"before": map[string]any{"name": beforeName, "tax_rate": beforeTax, "active": beforeActive},
			"after":  map[string]any{"name": afterName, "tax_rate": afterTax, "active": beforeActive},
		}, nil
	}
	if !access.Has(s, "hotels.create") && !access.Has(s, "admin.manage") {
		return nil, httpx.Denied()
	}
	if !access.PermissionTenantWide(s, "hotels.create") && !access.PermissionTenantWide(s, "admin.manage") {
		return nil, httpx.Bad("Creating a hotel requires business-wide authority.")
	}
	if b.S("name") == "" || b.S("code") == "" {
		return nil, httpx.Bad("Hotel name and code required.")
	}
	code, name := strings.ToUpper(b.S("code")), b.S("name")
	if err := x.QueryRow(c, sqlPostHotelInsert, t, code, name, tax).Scan(&id); err != nil {
		return nil, err
	}
	return map[string]any{"ok": true, "id": id, "after": map[string]any{"code": code, "name": name, "active": true}}, nil
}
