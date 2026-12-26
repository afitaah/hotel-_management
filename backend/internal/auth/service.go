package auth

import (
	"net/mail"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5/pgxpool"

	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

type Service struct{ DB *pgxpool.Pool }

const passwordLengthMessage = "Use at least 8 characters and no more than 72 bytes for the password."

func validPasswordLength(password string) bool {
	return len(password) <= 72 && utf8.RuneCountInString(password) >= 8
}

func ValidateUser(b request.Input) error {
	email := b.S("email")
	parsed, err := mail.ParseAddress(email)
	if err != nil || parsed.Address != email || len(email) > 254 || strings.ContainsAny(email, " \t\r\n") {
		return httpx.Bad("Enter a valid login email address.")
	}
	if b.S("name") == "" {
		return httpx.Bad("Enter a name.")
	}
	if !validPasswordLength(b.S("password")) {
		return httpx.Bad(passwordLengthMessage)
	}
	return nil
}
