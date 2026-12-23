package auth

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/audit"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func (a *Service) PasswordResetConfirm(w http.ResponseWriter, r *http.Request) {
	const action, mode = "password.reset", "password_recovery"
	c := r.Context()
	b, err := request.Body(w, r)
	if err != nil {
		failAccountChange(w, c, "", action, mode, err)
		return
	}
	password := b.S("password")
	if len(password) < 12 || len(password) > 72 {
		failAccountChange(w, c, "", action, mode, httpx.Bad("Password must be 12–72 characters."))
		return
	}

	hash := tokenHash(b.S("token"))
	invalidCode := httpx.Bad("Reset code is invalid or expired.")
	var accountID string
	err = pgx.BeginFunc(c, a.DB, func(tx pgx.Tx) error {
		var before audit.AccountState
		err := tx.QueryRow(c, sqlLockResetAccount, hash).Scan(
			&accountID, &before.MFAEnabled, &before.MFAEnrollmentOpen, &before.MustChangePassword,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return invalidCode
		}
		if err != nil {
			return err
		}
		// Recheck the code after taking the account lock, including a wait behind another code.
		tag, err := tx.Exec(c, sqlPasswordResetConsume, hash, accountID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return invalidCode
		}
		if _, err := tx.Exec(c, sqlResetPassword, accountID, password); err != nil {
			return err
		}
		if _, err := tx.Exec(c, sqlRevokeCredentialAccess, accountID, ""); err != nil {
			return err
		}
		return audit.WriteAccountChange(c, tx, accountID, action, mode, before, audit.AccountState{
			MFAEnabled: before.MFAEnabled,
		})
	})
	if err != nil {
		failAccountChange(w, c, accountID, action, mode, err)
		return
	}
	httpx.Reply(w, http.StatusOK, map[string]bool{"ok": true})
}

func (a *Service) ChangePassword(w http.ResponseWriter, r *http.Request) {
	const action, mode = "password.change", "session"
	c := r.Context()
	u, sessionHash, err := a.IdentitySession(r)
	if err != nil {
		failAccountChange(w, c, "", action, mode, err)
		return
	}
	b, err := request.Body(w, r)
	if err != nil {
		failAccountChange(w, c, u.ID, action, mode, err)
		return
	}
	password := b.S("password")
	if len(password) < 12 || len(password) > 72 {
		failAccountChange(w, c, u.ID, action, mode, httpx.Bad("New password must be 12–72 characters."))
		return
	}

	err = pgx.BeginFunc(c, a.DB, func(tx pgx.Tx) error {
		before, err := lockSessionAccount(c, tx, u.ID, sessionHash)
		if err != nil {
			return err
		}
		if before.MustChangePassword && password == b.S("current_password") {
			return httpx.Bad("Choose a different password.")
		}
		var id string
		err = tx.QueryRow(c, sqlChangePassword, u.ID, password, b.S("current_password")).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			return httpx.Bad("Current password is incorrect.")
		}
		if err != nil {
			return err
		}
		if _, err := tx.Exec(c, sqlRevokeCredentialAccess, u.ID, sessionHash); err != nil {
			return err
		}
		after := before
		after.MustChangePassword = false
		return audit.WriteAccountChange(c, tx, u.ID, action, mode, before, after)
	})
	if err != nil {
		failAccountChange(w, c, u.ID, action, mode, err)
		return
	}
	httpx.Reply(w, http.StatusOK, map[string]bool{"ok": true})
}

func (a *Service) ConfigureMfa(w http.ResponseWriter, r *http.Request) {
	const mode = "session"
	c := r.Context()
	u, sessionHash, err := a.IdentitySession(r)
	if err != nil {
		failAccountChange(w, c, "", "mfa.configure", mode, err)
		return
	}
	b, err := request.Body(w, r)
	if err != nil {
		failAccountChange(w, c, u.ID, "mfa.configure", mode, err)
		return
	}

	action := "mfa.disabled"
	code := b.S("code")
	if code == "" {
		code = b.S("pin")
	}
	switch {
	case b.B("enable") && code != "":
		action = "mfa.enabled"
	case b.B("enable"):
		action = "mfa.enrollment_started"
	case b.B("cancel_pending"):
		action = "mfa.enrollment_cancelled"
	}

	reply := map[string]any{"ok": true}
	err = pgx.BeginFunc(c, a.DB, func(tx pgx.Tx) error {
		before, err := lockSessionAccount(c, tx, u.ID, sessionHash)
		if err != nil {
			return err
		}
		after := before
		switch action {
		case "mfa.enrollment_started":
			if before.MFAEnabled {
				return httpx.Bad("MFA is already enabled. Disable it before enrolling again.")
			}
			secret, err := newTOTPSecret()
			if err != nil {
				return err
			}
			var email string
			if err := tx.QueryRow(c, sqlBeginMfa, u.ID, secret).Scan(&email); err != nil {
				return err
			}
			after.MFAEnrollmentOpen = true
			reply["secret"] = secret
			reply["otpauth_url"] = otpauthURL(email, secret)
		case "mfa.enabled":
			if !before.MFAEnrollmentOpen {
				return httpx.Bad("No pending MFA enrollment. Start setup again.")
			}
			var secret string
			if err := tx.QueryRow(c, sqlPendingMfaSecret, u.ID).Scan(&secret); err != nil {
				return err
			}
			if !verifyTOTP(secret, code, time.Now()) {
				return httpx.Bad("Invalid authenticator code.")
			}
			if _, err := tx.Exec(c, sqlConfirmMfa, u.ID); err != nil {
				return err
			}
			after.MFAEnabled = true
			after.MFAEnrollmentOpen = false
		case "mfa.enrollment_cancelled":
			if !before.MFAEnrollmentOpen {
				return httpx.Bad("No pending MFA enrollment to cancel.")
			}
			if _, err := tx.Exec(c, sqlCancelPendingMfa, u.ID); err != nil {
				return err
			}
			after.MFAEnrollmentOpen = false
		case "mfa.disabled":
			tag, err := tx.Exec(c, sqlDisableMfa, u.ID, b.S("password"))
			if err != nil {
				return err
			}
			if tag.RowsAffected() != 1 {
				return httpx.Bad("Password is incorrect.")
			}
			after.MFAEnabled = false
			after.MFAEnrollmentOpen = false
		}
		if before.MFAEnabled != after.MFAEnabled {
			if _, err := tx.Exec(c, sqlRevokeMfaChallenges, u.ID); err != nil {
				return err
			}
		}
		reply["mfa_enabled"] = after.MFAEnabled
		reply["mfa_pending"] = after.MFAEnrollmentOpen
		return audit.WriteAccountChange(c, tx, u.ID, action, mode, before, after)
	})
	if err != nil {
		failAccountChange(w, c, u.ID, action, mode, err)
		return
	}
	httpx.Reply(w, http.StatusOK, reply)
}

// Serialize account mutations with login and recovery, then recheck the session.
func lockSessionAccount(c context.Context, tx pgx.Tx, accountID, sessionHash string) (audit.AccountState, error) {
	var state audit.AccountState
	expired := httpx.Problem{Code: http.StatusUnauthorized, Message: "Session expired. Sign in again."}
	err := tx.QueryRow(c, sqlAccountSecurityLock, accountID).Scan(
		&state.MFAEnabled, &state.MFAEnrollmentOpen, &state.MustChangePassword,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return state, expired
	}
	if err != nil {
		return state, err
	}
	var active bool
	if err := tx.QueryRow(c, sqlAccountSessionStillActive, accountID, sessionHash).Scan(&active); err != nil {
		return state, err
	}
	if !active {
		return state, expired
	}
	return state, nil
}

func failAccountChange(w http.ResponseWriter, c context.Context, accountID, action, mode string, err error) {
	result, status := "error", http.StatusInternalServerError
	var problem httpx.Problem
	if errors.As(err, &problem) {
		status = problem.Code
		if status < 500 {
			result = "rejected"
		}
	}
	slog.WarnContext(c, "account security action failed", "request_id", request.ID(c), "user_id", accountID,
		"action", action, "mode", mode, "result", result, "status", status)
	httpx.Fail(w, err)
}
