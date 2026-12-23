package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"

	"errors"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"
	"hms.local/backend/internal/access"

	"hms.local/backend/internal/httpx"
)

func tokenHash(t string) string { s := sha256.Sum256([]byte(t)); return hex.EncodeToString(s[:]) }
func TokenHash(t string) string { return tokenHash(t) }
func NewToken() (string, error) { return token() }
func token() (string, error) {
	v := make([]byte, 32)
	_, e := rand.Read(v)
	return hex.EncodeToString(v), e
}
func bearerToken(r *http.Request) string {
	return strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
}
func (a *Service) Identity(r *http.Request) (access.Identity, error) {
	u, _, e := a.IdentitySession(r)
	return u, e
}
func (a *Service) IdentitySession(r *http.Request) (access.Identity, string, error) {
	var u access.Identity
	t := bearerToken(r)
	if t == "" {
		return u, "", httpx.Problem{Code: 401, Message: "Sign in required."}
	}
	hash := tokenHash(t)
	var mustChange bool
	e := a.DB.QueryRow(r.Context(), sqlIdentitySelect, hash).Scan(&u.ID, &u.Name, &u.Platform, &mustChange)
	if e == nil && mustChange && r.URL.Path != "/api/account/password" {
		return u, "", httpx.Problem{Code: 403, Message: "Change your temporary password before continuing."}
	}
	if errors.Is(e, pgx.ErrNoRows) {
		return u, "", httpx.Problem{Code: 401, Message: "Session expired. Sign in again."}
	}
	if e != nil {
		return u, "", e
	}
	if _, touchErr := a.DB.Exec(r.Context(), sqlIdentityTouch, hash); touchErr != nil {
		return u, "", touchErr
	}
	return u, hash, nil
}
