package httpx

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type Problem struct {
	Code    int
	Message string
}

func (p Problem) Error() string     { return p.Message }
func Bad(Message string) error      { return Problem{400, Message} }
func Denied() error                 { return Problem{403, "You do not have access to this operation."} }
func Conflict(Message string) error { return Problem{409, Message} }
func Reply(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
func Fail(w http.ResponseWriter, e error) {
	var p Problem
	var pe *pgconn.PgError
	switch {
	case errors.As(e, &p):
		Reply(w, p.Code, map[string]string{"error": p.Message})
	case errors.Is(e, pgx.ErrNoRows):
		Reply(w, 404, map[string]string{"error": "Record not found or unavailable."})
	case errors.As(e, &pe):
		if pe.Code == "23505" && (pe.ConstraintName == "login_email_unique" || pe.ConstraintName == "users_email_key" || pe.ConstraintName == "operators_email_key") {
			Reply(w, 409, map[string]string{"error": "This email is already in use. Enter a different login email."})
		} else if pe.Code == "23505" && pe.ConstraintName == "room_types_code_unique" {
			Reply(w, 409, map[string]string{"error": "That type code is already assigned at this hotel. Use a different code."})
		} else if pe.Code == "23P01" || pe.Code == "23505" {
			Reply(w, 409, map[string]string{"error": "Conflicting record or room is already booked."})
		} else if strings.HasPrefix(pe.Code, "22") || strings.HasPrefix(pe.Code, "23") {
			Reply(w, 400, map[string]string{"error": "Invalid data or conflicting reference."})
		} else {
			log.Printf("database error: %v", e)
			Reply(w, 500, map[string]string{"error": "Database operation failed."})
		}
	default:
		log.Printf("request error: %v", e)
		Reply(w, 500, map[string]string{"error": "Operation failed."})
	}
}
