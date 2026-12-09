package auth

import (
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"

	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

type Service struct{ DB *pgxpool.Pool }

func ValidateUser(b request.Input) error {
	if b.S("name") == "" || !strings.Contains(b.S("email"), "@") || len(b.S("password")) < 12 || len(b.S("password")) > 72 {
		return httpx.Bad("Name, valid email and password of 12–72 bytes required.")
	}
	return nil
}
