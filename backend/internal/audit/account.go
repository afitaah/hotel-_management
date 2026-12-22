package audit

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/request"
)

type AccountState struct {
	MFAEnabled         bool `json:"mfa_enabled"`
	MFAEnrollmentOpen  bool `json:"mfa_enrollment_open"`
	MustChangePassword bool `json:"must_change_password"`
}

// WriteAccountChange records global account changes outside the hotel audit trail.
func WriteAccountChange(ctx context.Context, tx pgx.Tx, accountID, action, mode string, before, after AccountState) error {
	prior, err := json.Marshal(before)
	if err != nil {
		return err
	}
	next, err := json.Marshal(after)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO account_security_events(user_id,action,mode,request_id,before_state,after_state)
VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb)`, accountID, action, mode, request.ID(ctx), string(prior), string(next))
	return err
}
