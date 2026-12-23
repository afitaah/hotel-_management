package platform

import (
	"context"
	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

// Extra access is a removable assignment for the first property only.
// The protected company-wide owner role always keeps its monitoring permissions.
var ownerTasks = map[string][]string{
	"rooms":     {"room_types.create", "room_types.update", "rooms.create", "rooms.update", "rooms.ready", "rates.create", "rates.update"},
	"reception": {"guests.view", "guests.create", "reservations.create", "reservations.cancel", "stays.check_in", "stays.extend", "stays.check_out"},
	"payments":  {"payments.collect", "folios.charge"},
	"team":      {"members.view", "members.create", "members.update", "roles.view", "roles.assign", "roles.revoke", "hotels.view"},
}

func addOwnerTasks(ctx context.Context, tx pgx.Tx, caps map[string]bool, b request.Input, tenant, hotel, user string) error {
	tasks := b.A("owner_tasks")
	if len(tasks) == 0 {
		return nil
	}
	if !caps[access.CapAccessDelegate] {
		return httpx.Denied()
	}
	if !b.B("confirm_owner_access") {
		return httpx.Bad("Confirm the additional owner permissions.")
	}
	var role string
	if err := tx.QueryRow(ctx, `INSERT INTO roles(tenant_id,title,system_role) VALUES($1,'Property management',false) RETURNING id::text`, tenant).Scan(&role); err != nil {
		return err
	}
	seen := map[string]bool{}
	for _, task := range tasks {
		codes, ok := ownerTasks[task]
		if !ok || seen[task] {
			return httpx.Bad("Choose a valid set of owner tasks.")
		}
		seen[task] = true
		for _, code := range codes {
			if _, err := tx.Exec(ctx, sqlHandleInsert7, tenant, role, code); err != nil {
				return err
			}
		}
	}
	_, err := tx.Exec(ctx, `INSERT INTO assignments(tenant_id,user_id,role_id,hotel_id) VALUES($1,$2,$3,$4)`, tenant, user, role, hotel)
	return err
}
