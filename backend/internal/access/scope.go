package access

import (
	"context"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
)

type Identity struct {
	ID       string
	Name     string
	Platform bool
}
type Scope struct {
	User          Identity
	Tenant, Hotel string
	Perm          map[string]bool
}

func Resolve(ctx context.Context, tx pgx.Tx, u Identity, t, h string) (Scope, error) {
	s := Scope{u, t, h, map[string]bool{}}
	if t == "" || h == "" {
		return s, httpx.Bad("Select tenant and hotel.")
	}
	if e := database.SetTenant(ctx, tx, t); e != nil {
		return s, e
	}
	var ok bool
	e := tx.QueryRow(ctx, sqlResolveSelect, t, u.ID, h).Scan(&ok)
	if e != nil {
		return s, e
	}
	if !ok {
		return s, httpx.Denied()
	}
	rs, e := tx.Query(ctx, sqlResolveSelect2, t, u.ID, h)
	if e != nil {
		return s, e
	}
	defer rs.Close()
	for rs.Next() {
		var p string
		if e = rs.Scan(&p); e != nil {
			return s, e
		}
		s.Perm[p] = true
	}
	return s, rs.Err()
}
func Require(s Scope, p string) error {
	if !s.Perm[p] {
		return httpx.Denied()
	}
	return nil
}
