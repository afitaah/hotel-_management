package roles

import (
	"context"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func PostRole(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	if b.S("title") == "" || len(b.A("permissions")) == 0 {
		return nil, httpx.Bad("Title and permissions required.")
	}
	id := b.S("id")
	var e error
	if id == "" {
		e = x.QueryRow(c, sqlPostRoleInsert, t, b.S("title")).Scan(&id)
	} else {
		e = x.QueryRow(c, sqlPostRoleUpdate, t, id, b.S("title")).Scan(&id)
		if e == nil {
			_, e = x.Exec(c, sqlPostRoleDelete, t, id)
		}
	}
	if e != nil {
		return nil, e
	}
	for _, p := range b.A("permissions") {
		if _, e = x.Exec(c, sqlPostRoleInsert2, t, id, p); e != nil {
			return nil, e
		}
	}
	return map[string]string{"id": id}, nil
}

func PostAssignment(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	return database.Exec(c, x, sqlPostAssignmentInsert, t, b.S("user_id"), b.S("role_id"), b.S("hotel_id"))
}

func PostRevoke(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	t := s.Tenant
	return database.Exec(c, x, sqlPostRevokeDelete, t, b.S("id"))
}
