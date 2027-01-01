package access

import (
	"context"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
)

type Identity struct {
	ID       string
	Name     string
	Platform bool
}

// PermScope records which hotels a permission was granted for.
// TenantWide means at least one source used hotel_id IS NULL.
type PermScope struct {
	TenantWide bool
	Hotels     map[string]bool
}

type Scope struct {
	User          Identity
	Tenant, Hotel string
	HotelActive   bool
	Perm          map[string]bool
	ScopeByPerm   map[string]*PermScope
	Mode          string

	ManagementCaps map[string]bool
	LanguageHeader string
}

func Resolve(ctx context.Context, tx pgx.Tx, u Identity, t, h string) (Scope, error) {
	s := Scope{
		User:        u,
		Tenant:      t,
		Hotel:       h,
		HotelActive: true, // membership resolve requires an active hotel
		Perm:        map[string]bool{},
		ScopeByPerm: map[string]*PermScope{},
		Mode:        ModeMember,
	}
	if t == "" || h == "" {
		return s, httpx.Bad("Select tenant and hotel.")
	}
	if e := database.SetTenant(ctx, tx, t); e != nil {
		return s, e
	}
	ok, e := MemberCanEnterHotel(ctx, tx, t, u.ID, h)
	if e != nil {
		return s, e
	}
	if !ok {
		return s, httpx.Denied()
	}
	if e = loadPermScopes(ctx, tx, &s, sqlResolvePermScopes, t, u.ID); e != nil {
		return s, e
	}
	if e = loadPermScopes(ctx, tx, &s, sqlResolveGrantScopes, t, u.ID); e != nil {
		return s, e
	}
	// Staff operations use the scoped directory, never generic administrative
	// grants. Keep the stored assignments intact for history and recovery.
	for _, code := range []string{"staff.manage", "roles.view", "roles.create", "roles.update", "roles.assign", "roles.revoke", "members.view", "members.create", "members.update", "members.deactivate", "menus.view", "menus.manage", "modules.view", "modules.manage"} {
		delete(s.Perm, code)
		delete(s.ScopeByPerm, code)
	}
	level, err := StaffAuthority(ctx, tx, s)
	if err != nil {
		return s, err
	}
	if level != "" {
		s.Perm["staff.manage"] = true
	}
	if s.Perm["housekeeping.view"] && !s.Perm["housekeeping.manage"] {
		if level != "" {
			s.Perm["housekeeping.assign"] = true
		} else {
			var assigned bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM assignments a JOIN roles r ON r.id=a.role_id
			 WHERE a.tenant_id=$1 AND a.user_id=$2 AND (a.hotel_id=$3 OR a.hotel_id IS NULL) AND r.code='STAFF_HOUSEKEEPING')`, t, u.ID, h).Scan(&assigned); err != nil {
				return s, err
			}
			if assigned {
				s.Perm["housekeeping.assigned"] = true
			}
		}
	}
	return s, nil
}

// MemberCanEnterHotel checks workspace eligibility in a tenant-scoped transaction.
func MemberCanEnterHotel(ctx context.Context, tx pgx.Tx, tenant, user, hotel string) (bool, error) {
	var allowed bool
	err := tx.QueryRow(ctx, sqlMemberCanEnterHotel, tenant, user, hotel).Scan(&allowed)
	return allowed, err
}

func loadPermScopes(ctx context.Context, tx pgx.Tx, s *Scope, q, tenant, userID string) error {
	rs, err := tx.Query(ctx, q, tenant, userID, s.Hotel)
	if err != nil {
		return err
	}
	defer rs.Close()
	for rs.Next() {
		var code string
		var hotelID *string
		if err = rs.Scan(&code, &hotelID); err != nil {
			return err
		}
		addPermSource(s, code, hotelID)
	}
	return rs.Err()
}

func addPermSource(s *Scope, code string, hotelID *string) {
	ps := s.ScopeByPerm[code]
	if ps == nil {
		ps = &PermScope{Hotels: map[string]bool{}}
		s.ScopeByPerm[code] = ps
	}
	if hotelID == nil || *hotelID == "" {
		ps.TenantWide = true
	} else {
		ps.Hotels[*hotelID] = true
	}
	if ps.TenantWide || (hotelID != nil && *hotelID != "" && *hotelID == s.Hotel) {
		s.Perm[code] = true
	}
}

// PermissionTenantWide reports whether code was granted business-wide.
// admin.manage does not override other permission codes; call sites that
// intentionally accept the legacy capability must check it explicitly.
func PermissionTenantWide(s Scope, code string) bool {
	if s.Mode == ModePlatformManagement {
		return s.Perm[code]
	}
	ps := s.ScopeByPerm[code]
	return ps != nil && ps.TenantWide
}

// PermissionCoversHotel reports whether code may be used at hotelID.
func PermissionCoversHotel(s Scope, code, hotelID string) bool {
	if hotelID == "" {
		return false
	}
	if s.Mode == ModePlatformManagement {
		return s.Perm[code]
	}
	ps := s.ScopeByPerm[code]
	if ps == nil {
		return false
	}
	if ps.TenantWide {
		return true
	}
	return ps.Hotels[hotelID]
}

// HotelAuthorized reports whether the actor may see hotelID in lists.
// Mutations must use PermissionCoversHotel with the specific permission.
func HotelAuthorized(s Scope, hotelID string) bool {
	if hotelID == "" {
		return false
	}
	if s.Mode == ModePlatformManagement {
		return true
	}
	if hotelID == s.Hotel {
		return true
	}
	for _, ps := range s.ScopeByPerm {
		if ps != nil && ps.TenantWide {
			return true
		}
	}
	return false
}

func Require(s Scope, p string) error {
	if !s.Perm[p] {
		return httpx.Denied()
	}
	return nil
}
