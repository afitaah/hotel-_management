package members

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/auth"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/request"
)

func PostMember(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	if e := auth.ValidateUser(b); e != nil {
		return nil, e
	}
	var id string
	e := x.QueryRow(c, sqlPostMemberInsert, strings.ToLower(b.S("email")), b.S("name"), b.S("password")).Scan(&id)
	if e != nil {
		return nil, e
	}
	return database.Exec(c, x, sqlPostMemberInsert2, t, id)
}
