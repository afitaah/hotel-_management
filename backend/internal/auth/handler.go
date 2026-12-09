package auth

import (
	"context"
	"errors"
	"fmt"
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
	var u access.Identity
	var mfaEnabled, mustChange bool
	e = a.DB.QueryRow(r.Context(), sqlLoginSelect, strings.ToLower(b.S("email")), b.S("password")).Scan(&u.ID, &u.Name, &u.Platform, &mfaEnabled, &mustChange)
	if errors.Is(e, pgx.ErrNoRows) {
		httpx.Fail(w, httpx.Problem{Code: 401, Message: "Invalid email or password."})
		return
	}
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	if mfaEnabled {
		ticket, e := token()
		if e != nil {
			httpx.Fail(w, e)
			return
		}
		_, e = a.DB.Exec(r.Context(), sqlMfaChallengeInsert, tokenHash(ticket), u.ID)
		if e != nil {
			httpx.Fail(w, e)
			return
		}
		httpx.Reply(w, 200, map[string]any{
			"mfa_required": true,
			"mfa_token":    ticket,
			"name":         u.Name,
		})
		return
	}
	a.issueSession(w, r.Context(), u, mustChange)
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
	var u access.Identity
	var mustChange bool
	var secret string
	e = a.DB.QueryRow(r.Context(), sqlMfaChallengeSelect, tokenHash(b.S("mfa_token"))).Scan(&u.ID, &u.Name, &u.Platform, &mustChange, &secret)
	if errors.Is(e, pgx.ErrNoRows) {
		httpx.Fail(w, httpx.Problem{Code: 401, Message: "Invalid or expired MFA challenge."})
		return
	}
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	if !verifyTOTP(secret, code, time.Now()) {
		httpx.Fail(w, httpx.Problem{Code: 401, Message: "Invalid authenticator code."})
		return
	}
	_, _ = a.DB.Exec(r.Context(), sqlMfaChallengeDelete, tokenHash(b.S("mfa_token")))
	a.issueSession(w, r.Context(), u, mustChange)
}

func (a *Service) AuthCapabilities(w http.ResponseWriter, r *http.Request) {
	httpx.Reply(w, 200, map[string]any{
		"reset_delivery": mailDriver(),
		"mfa":            "totp",
	})
}

func (a *Service) issueSession(w http.ResponseWriter, c context.Context, u access.Identity, mustChange bool) {
	t, e := token()
	if e == nil {
		_, e = a.DB.Exec(c, sqlLoginInsert, tokenHash(t), u.ID)
	}
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	httpx.Reply(w, 200, map[string]any{
		"token":                t,
		"name":                 u.Name,
		"platform":             u.Platform,
		"must_change_password": mustChange,
	})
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
	email := strings.ToLower(b.S("email"))
	// Always return the same shape so callers cannot probe account existence.
	reply := map[string]any{
		"ok":       true,
		"message":  "If that account exists, a reset message was queued for delivery.",
		"delivery": driver,
	}
	var userID, userEmail string
	e = a.DB.QueryRow(r.Context(), sqlPasswordResetFindUser, email).Scan(&userID, &userEmail)
	if e == nil {
		resetToken, err := token()
		if err == nil {
			_, err = a.DB.Exec(r.Context(), sqlPasswordResetInsert, tokenHash(resetToken), userID)
		}
		if err == nil {
			subject := "Haven HMS password reset"
			body := fmt.Sprintf("Use this one-time reset code within 30 minutes:\n\n%s\n", resetToken)
			switch driver {
			case "outbox":
				// Local developer mail log only — codes are never exposed through the application API.
				_, err = a.DB.Exec(r.Context(), sqlMailOutboxInsert, userEmail, subject, body)
				reply["message"] = "If that account exists, a reset message was placed in the local mail outbox. Authorized developers can read it with scripts/read-mail-outbox.ps1."
			case "smtp":
				err = deliverSMTP(userEmail, subject, body)
				if err == nil {
					// Durable delivery log after a successful send attempt.
					_, _ = a.DB.Exec(r.Context(), sqlMailOutboxInsert, userEmail, subject, body)
					reply["message"] = "If that account exists, a reset email was sent."
				}
			}
		}
		// Disposable local echo — never the default delivery path; requires explicit env flag.
		if err == nil && resetToken != "" && strings.EqualFold(strings.TrimSpace(os.Getenv("HMS_EXPOSE_RESET_TOKEN")), "true") {
			reply["dev_reset_token"] = resetToken
		}
		if err != nil && driver == "smtp" {
			httpx.Fail(w, httpx.Problem{Code: 503, Message: "Password reset email could not be delivered."})
			return
		}
	}
	httpx.Reply(w, 200, reply)
}

func (a *Service) PasswordResetConfirm(w http.ResponseWriter, r *http.Request) {
	b, e := request.Body(w, r)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	pass := b.S("password")
	if len(pass) < 12 || len(pass) > 72 {
		httpx.Fail(w, httpx.Bad("Password must be 12–72 characters."))
		return
	}
	var id string
	e = a.DB.QueryRow(r.Context(), sqlPasswordResetConfirm, tokenHash(b.S("token")), pass).Scan(&id)
	if errors.Is(e, pgx.ErrNoRows) {
		httpx.Fail(w, httpx.Bad("Reset code is invalid or expired."))
		return
	}
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	_, _ = a.DB.Exec(r.Context(), sqlPasswordResetMark, tokenHash(b.S("token")))
	httpx.Reply(w, 200, map[string]bool{"ok": true})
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

func (a *Service) ChangePassword(w http.ResponseWriter, r *http.Request) {
	u, e := a.Identity(r)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	b, e := request.Body(w, r)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	next := b.S("password")
	if len(next) < 12 || len(next) > 72 {
		httpx.Fail(w, httpx.Bad("New password must be 12–72 characters."))
		return
	}
	var id string
	e = a.DB.QueryRow(r.Context(), sqlChangePassword, u.ID, next, b.S("current_password")).Scan(&id)
	if errors.Is(e, pgx.ErrNoRows) {
		httpx.Fail(w, httpx.Bad("Current password is incorrect."))
		return
	}
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	httpx.Reply(w, 200, map[string]bool{"ok": true})
}

func (a *Service) ConfigureMfa(w http.ResponseWriter, r *http.Request) {
	u, e := a.Identity(r)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	b, e := request.Body(w, r)
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	if b.B("enable") {
		code := b.S("code")
		if code == "" {
			code = b.S("pin")
		}
		// Confirm pending enrollment with a valid authenticator code.
		if code != "" {
			var secret string
			e = a.DB.QueryRow(r.Context(), sqlPendingMfaSecret, u.ID).Scan(&secret)
			if errors.Is(e, pgx.ErrNoRows) {
				httpx.Fail(w, httpx.Bad("No pending MFA enrollment. Start setup again."))
				return
			}
			if e != nil {
				httpx.Fail(w, e)
				return
			}
			if !verifyTOTP(secret, code, time.Now()) {
				httpx.Fail(w, httpx.Bad("Invalid authenticator code."))
				return
			}
			var id string
			e = a.DB.QueryRow(r.Context(), sqlConfirmMfa, u.ID).Scan(&id)
			if e != nil {
				httpx.Fail(w, e)
				return
			}
			httpx.Reply(w, 200, map[string]any{"ok": true, "mfa_enabled": true, "mfa_pending": false})
			return
		}
		// Begin enrollment: secret is stored, but MFA stays off until confirmed.
		secret, err := newTOTPSecret()
		if err != nil {
			httpx.Fail(w, err)
			return
		}
		var id, email string
		e = a.DB.QueryRow(r.Context(), sqlBeginMfa, u.ID, secret).Scan(&id, &email)
		if errors.Is(e, pgx.ErrNoRows) {
			httpx.Fail(w, httpx.Bad("MFA is already enabled. Disable it before enrolling again."))
			return
		}
		if e != nil {
			httpx.Fail(w, e)
			return
		}
		httpx.Reply(w, 200, map[string]any{
			"ok":          true,
			"mfa_enabled": false,
			"mfa_pending": true,
			"secret":      secret,
			"otpauth_url": otpauthURL(email, secret),
		})
		return
	}
	// Cancel unfinished enrollment without a password when MFA is not yet active.
	if b.B("cancel_pending") {
		var id string
		e = a.DB.QueryRow(r.Context(), sqlCancelPendingMfa, u.ID).Scan(&id)
		if errors.Is(e, pgx.ErrNoRows) {
			httpx.Fail(w, httpx.Bad("No pending MFA enrollment to cancel."))
			return
		}
		if e != nil {
			httpx.Fail(w, e)
			return
		}
		httpx.Reply(w, 200, map[string]any{"ok": true, "mfa_enabled": false, "mfa_pending": false})
		return
	}
	var id string
	e = a.DB.QueryRow(r.Context(), sqlDisableMfa, u.ID, b.S("password")).Scan(&id)
	if errors.Is(e, pgx.ErrNoRows) {
		httpx.Fail(w, httpx.Bad("Password is incorrect."))
		return
	}
	if e != nil {
		httpx.Fail(w, e)
		return
	}
	httpx.Reply(w, 200, map[string]any{"ok": true, "mfa_enabled": false, "mfa_pending": false})
}
