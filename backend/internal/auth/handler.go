package auth

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/access"

	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func mailDriver() string {
	d := strings.ToLower(strings.TrimSpace(os.Getenv("HMS_MAIL_DRIVER")))
	if d == "" {
		return "none"
	}
	return d
}

func (a *Service) Login(w http.ResponseWriter, r *http.Request) {
	b, e := request.Body(w, r)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	c := r.Context()
	var reply map[string]any
	e = pgx.BeginFunc(c, a.DB, func(tx pgx.Tx) error {
		var u access.Identity
		var mfaEnabled, mustChange bool
		err := tx.QueryRow(c, sqlLoginSelect, strings.ToLower(b.S("email")), b.S("password")).Scan(&u.ID, &u.Name, &u.Platform, &mfaEnabled, &mustChange)
		if errors.Is(err, pgx.ErrNoRows) {
			return httpx.Problem{Code: 401, Message: "Invalid email or password."}
		}
		if err != nil {
			return err
		}
		if !mfaEnabled {
			reply, err = issueSession(c, tx, u, mustChange)
			return err
		}
		ticket, err := token()
		if err != nil {
			return err
		}
		if _, err = tx.Exec(c, sqlMfaChallengeInsert, tokenHash(ticket), u.ID); err != nil {
			return err
		}
		reply = map[string]any{"mfa_required": true, "mfa_token": ticket, "name": u.Name}
		return nil
	})
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	httpx.Reply(w, 200, reply)
}

func (a *Service) LoginMfa(w http.ResponseWriter, r *http.Request) {
	b, e := request.Body(w, r)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	code := b.S("code")
	if code == "" {
		code = b.S("pin")
	}
	c := r.Context()
	hash := tokenHash(b.S("mfa_token"))
	invalidChallenge := httpx.Problem{Code: 401, Message: "Invalid or expired MFA challenge."}
	var reply map[string]any
	e = pgx.BeginFunc(c, a.DB, func(tx pgx.Tx) error {
		var u access.Identity
		var mustChange bool
		var secret string
		err := tx.QueryRow(c, sqlMfaChallengeSelect, hash).Scan(&u.ID, &u.Name, &u.Platform, &mustChange, &secret)
		if errors.Is(err, pgx.ErrNoRows) {
			return invalidChallenge
		}
		if err != nil {
			return err
		}
		if !verifyTOTP(secret, code, time.Now()) {
			return httpx.Problem{Code: 401, Message: "Invalid authenticator code."}
		}
		tag, err := tx.Exec(c, sqlMfaChallengeConsume, hash)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return invalidChallenge
		}
		reply, err = issueSession(c, tx, u, mustChange)
		return err
	})
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	httpx.Reply(w, 200, reply)
}

func (a *Service) AuthCapabilities(w http.ResponseWriter, r *http.Request) {
	httpx.Reply(w, 200, map[string]any{
		"reset_delivery": mailDriver(),
		"mfa":            "totp",
	})
}

func issueSession(c context.Context, tx pgx.Tx, u access.Identity, mustChange bool) (map[string]any, error) {
	t, err := token()
	if err != nil {
		return nil, err
	}
	if _, err := tx.Exec(c, sqlLoginInsert, tokenHash(t), u.ID); err != nil {
		return nil, err
	}
	return map[string]any{
		"token":                t,
		"name":                 u.Name,
		"platform":             u.Platform,
		"must_change_password": mustChange,
	}, nil
}

func (a *Service) Logout(w http.ResponseWriter, r *http.Request) {
	t := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	_, e := a.DB.Exec(r.Context(), sqlLogoutDelete, tokenHash(t))
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	httpx.Reply(w, 200, map[string]bool{"ok": true})
}

func (a *Service) PasswordResetRequest(w http.ResponseWriter, r *http.Request) {
	b, e := request.Body(w, r)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	driver := mailDriver()
	if driver == "none" {
		httpx.Fail(w, httpx.Problem{Code: 503, Message: "Password reset delivery is not configured."})
		return
	}
	if driver == "smtp" && !smtpConfigured() {
		httpx.Fail(w, httpx.Problem{Code: 503, Message: "SMTP delivery is not configured (set HMS_SMTP_HOST and HMS_SMTP_FROM)."})
		return
	}
	if driver != "outbox" && driver != "smtp" {
		httpx.Fail(w, httpx.Problem{Code: 503, Message: "Password reset delivery is not configured."})
		return
	}
	message := "If that account exists, check your email for the reset code."
	if driver == "outbox" {
		message = "If that account exists, an authorized local developer can retrieve its reset code from the local mail outbox."
	}
	reply := map[string]any{
		"ok":       true,
		"message":  message,
		"delivery": driver,
	}
	c := r.Context()
	var userID, userEmail string
	e = a.DB.QueryRow(c, sqlPasswordResetFindUser, strings.ToLower(b.S("email"))).Scan(&userID, &userEmail)
	if e != nil && !errors.Is(e, pgx.ErrNoRows) {
		httpx.Fail(w, e)
		return
	}
	if e == nil && a.deliverPasswordReset(c, driver, userID, userEmail) != nil {
		slog.WarnContext(c, "password reset delivery failed", "request_id", request.ID(c), "driver", driver)
	}
	httpx.Reply(w, 200, reply)
}

func (a *Service) deliverPasswordReset(c context.Context, driver, userID, email string) error {
	code, err := token()
	if err != nil {
		return err
	}
	hash := tokenHash(code)
	const subject = "Haven HMS password reset"
	body := fmt.Sprintf("Use this one-time reset code within 30 minutes:\n\n%s\n", code)
	if driver == "outbox" {
		_, err := a.DB.Exec(c, sqlQueueLocalPasswordReset, hash, userID, email, subject, body)
		return err
	}
	if _, err := a.DB.Exec(c, sqlPasswordResetInsert, hash, userID); err != nil {
		return err
	}
	if err := deliverSMTP(c, email, subject, body); err != nil {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(c), 3*time.Second)
		defer cancel()
		_, cleanupErr := a.DB.Exec(cleanup, sqlPasswordResetDiscard, hash)
		return errors.Join(err, cleanupErr)
	}
	if _, err := a.DB.Exec(c, sqlLogPasswordResetDelivery, email, subject); err != nil {
		slog.WarnContext(c, "password reset delivery metadata could not be recorded", "request_id", request.ID(c))
	}
	return nil
}

func (a *Service) AccountProfile(w http.ResponseWriter, r *http.Request) {
	u, e := a.Identity(r)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	var id, name, email string
	var platform, mfa, mfaPending, mustChange bool
	e = a.DB.QueryRow(r.Context(), sqlAccountProfile, u.ID).Scan(&id, &name, &email, &platform, &mfa, &mfaPending, &mustChange)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	httpx.Reply(w, 200, map[string]any{
		"id":                   id,
		"name":                 name,
		"email":                email,
		"platform":             platform,
		"mfa_enabled":          mfa,
		"mfa_pending":          mfaPending && !mfa,
		"must_change_password": mustChange,
	})
}
