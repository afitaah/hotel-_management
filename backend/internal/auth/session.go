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
func token() (string, error) {
	v := make([]byte, 32)
	_, e := rand.Read(v)
	return hex.EncodeToString(v), e
}
func (a *Service) Identity(r *http.Request) (access.Identity, error) {
	var u access.Identity
	t := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	if t == "" {
		return u, httpx.Problem{Code: 401, Message: "Sign in required."}
	}
	hash := tokenHash(t)
	e := a.DB.QueryRow(r.Context(), sqlIdentitySelect, hash).Scan(&u.ID, &u.Name, &u.Platform)
	if errors.Is(e, pgx.ErrNoRows) {
		return u, httpx.Problem{Code: 401, Message: "Session expired. Sign in again."}
	}
	if e != nil {
		return u, e
	}
	if _, touchErr := a.DB.Exec(r.Context(), sqlIdentityTouch, hash); touchErr != nil {
		return u, touchErr
	}
	return u, nil
}
