package reservations

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func StayHistory(ctx context.Context, tx pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	return database.List(ctx, tx, `SELECT e.previous_departure,e.departure,e.created_at,e.automatic,u.name actor
 FROM stay_extensions e JOIN users u ON u.id=e.actor
 WHERE e.tenant_id=$1 AND e.hotel_id=$2 AND e.reservation_id=$3
 ORDER BY e.created_at,e.previous_departure`, s.Tenant, s.Hotel, b.S("id"))
}

func ChangeStayType(ctx context.Context, tx pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	if string(b["flexible"]) != "true" && string(b["flexible"]) != "false" {
		return nil, httpx.Bad("Choose a stay type.")
	}
	if err := database.LockHotel(ctx, tx, s.Tenant, s.Hotel); err != nil {
		return nil, err
	}
	flexible := b.B("flexible")
	result, err := tx.Exec(ctx, `UPDATE reservations SET flexible=$4,daily_review=false
 WHERE tenant_id=$1 AND hotel_id=$2 AND id=$3 AND status IN ('CONFIRMED','CHECKED_IN')
 AND flexible<>$4 AND departure=$5::date`, s.Tenant, s.Hotel, b.S("id"), flexible, b.S("departure"))
	if err != nil {
		return nil, err
	}
	if result.RowsAffected() != 1 {
		return nil, httpx.Conflict("Stay changed. Refresh and review the departure.")
	}
	return map[string]any{"ok": true, "before": map[string]any{"flexible": !flexible}, "after": map[string]any{"flexible": flexible}}, nil
}

// Called only under the hotel's night-audit lock, after the business day ends.
// A conflict rolls back every renewal and charge in the same closing transaction.
func RenewFlexible(ctx context.Context, tx pgx.Tx, s access.Scope, day string) error {
	rows, err := tx.Query(ctx, `SELECT id::text,($3::date+1)::text,gen_random_uuid()::text
 FROM reservations WHERE tenant_id=$1 AND hotel_id=$2 AND status='CHECKED_IN'
 AND flexible AND departure=$3::date ORDER BY id`, s.Tenant, s.Hotel, day)
	if err != nil {
		return err
	}
	type renewal struct{ ID, Next, Key string }
	due, err := pgx.CollectRows(rows, pgx.RowToStructByPos[renewal])
	if err != nil {
		return err
	}
	for _, r := range due {
		var quote string
		err = tx.QueryRow(ctx, extensionQuote, s.Tenant, s.Hotel, r.ID, day, r.Next).Scan(&quote)
		if errors.Is(err, pgx.ErrNoRows) {
			return httpx.Conflict("Flexible stay cannot renew. Check for a conflicting reservation or unavailable room in Stay Management.")
		}
		if err != nil {
			return err
		}
		if _, err = saveExtension(ctx, tx, s, r.ID, day, r.Next, r.Key, quote, quote, true); err != nil {
			return err
		}
	}
	return nil
}
