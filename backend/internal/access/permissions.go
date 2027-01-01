package access

import "hms.local/backend/internal/httpx"

var SettingsViewPermissions = []string{
	"staff.manage", "hotels.view", "members.view", "roles.view", "menus.view", "modules.view", "admin.manage",
}

// MonitoringDefaultPermissions is granted to newly provisioned hotel owners.
var MonitoringDefaultPermissions = []string{
	"dashboard.view",
	"expenses.view", "expenses.create", "expenses.void",
	"rooms.view",
	"room_types.view",
	"rates.view",
	"reservations.view",
	"folios.view",
	"housekeeping.view",
	"audit.view",
}

// Stored hotel grants cannot authorize changes to an existing role.
func CanEditRoles(s Scope) bool {
	return s.Mode == ModePlatformManagement && s.ManagementCaps[CapAccessDelegate] && Has(s, "roles.update")
}

func Has(s Scope, code string) bool {
	return s.Perm[code]
}

// RequireAny allows access when the scope includes at least one listed permission.
func RequireAny(s Scope, codes ...string) error {
	for _, code := range codes {
		if s.Perm[code] {
			return nil
		}
	}
	return httpx.Denied()
}
