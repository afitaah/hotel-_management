package grants

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func grantHotel(b request.Input) string {
	h := b.S("hotel_id")
	if strings.EqualFold(h, "ALL") {
		return ""
	}
	return h
}

func PostDelegation(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	if !access.CanManageDelegation(s) {
		return nil, httpx.Denied()
	}
	reason := b.S("reason")
	if len(reason) < 3 {
		return nil, httpx.Bad("Provide a short reason for changing this delegation.")
	}
	id := b.S("id")
	if id != "" {
		var delegate, recipient, code, hotel, action string
		err := x.QueryRow(c, sqlDelegationDelete, s.Tenant, id).Scan(&delegate, &recipient, &code, &hotel, &action)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, httpx.Conflict("Delegation was already removed or could not be found.")
		}
		if err != nil {
			return nil, err
		}
		return delegationResult(id, delegate, recipient, code, hotel, action, reason, false), nil
	}

	delegate, recipient, code := b.S("delegate_user_id"), b.S("recipient_user_id"), b.S("permission_code")
	hotel, action := grantHotel(b), b.S("action")
	if delegate == "" || recipient == "" || code == "" || strings.EqualFold(delegate, recipient) {
		return nil, httpx.Bad("Choose a delegate, a different recipient, and a permission.")
	}
	if action != "grant" && action != "revoke" {
		return nil, httpx.Bad("Choose whether to allow granting or revoking.")
	}
	if err := validateGrantDestination(c, x, s.Tenant, code, hotel); err != nil {
		return nil, err
	}
	for _, user := range []string{delegate, recipient} {
		var active bool
		if err := x.QueryRow(c, sqlMembershipActive, s.Tenant, user).Scan(&active); err != nil {
			return nil, err
		}
		if !active {
			return nil, httpx.Bad("The delegate and recipient must be active members of this business.")
		}
	}
	err := x.QueryRow(c, sqlDelegationInsert, s.Tenant, delegate, recipient, code, hotel, action, s.User.ID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, httpx.Conflict("This delegation already exists.")
	}
	if err != nil {
		return nil, err
	}
	return delegationResult(id, delegate, recipient, code, hotel, action, reason, true), nil
}

func delegationResult(id, delegate, recipient, code, hotel, action, reason string, active bool) map[string]any {
	detail := map[string]any{
		"delegate_user_id": delegate, "user_id": recipient, "permission_code": code,
		"hotel_id": hotel, "action": action,
	}
	return map[string]any{
		"ok": true, "id": id, "hotel_id": hotel, "reason": reason,
		"before": map[string]any{"active": !active},
		"after":  map[string]any{"active": active, "delegation": detail, "reason": reason},
	}
}
