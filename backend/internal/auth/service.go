package auth

import (
	"net/mail"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"

	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

type Service struct{ DB *pgxpool.Pool }

func ValidateUser(b request.Input) error {
	email := b.S("email")
	parsed, err := mail.ParseAddress(email)
	if err != nil || parsed.Address != email || len(email) > 254 || strings.ContainsAny(email, " \t\r\n") {
		return httpx.Bad("Enter a valid login email address.")
	}
	if b.S("name") == "" || len(b.S("password")) < 12 || len(b.S("password")) > 72 {
		return httpx.Bad("Name, valid email and password of 12–72 bytes required.")
	}
	return nil
}
