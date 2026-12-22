package database

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/httpx"
)

func SetTenant(ctx context.Context, tx pgx.Tx, t string) error {
	_, e := tx.Exec(ctx, `SELECT set_config('app.tenant_id',$1,true)`, t)
	return e
}
func List(ctx context.Context, tx pgx.Tx, q string, args ...any) (json.RawMessage, error) {
	var raw []byte
	e := tx.QueryRow(ctx, `SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (`+q+`) x`, args...).Scan(&raw)
	return json.RawMessage(raw), e
}
func Object(ctx context.Context, tx pgx.Tx, q string, args ...any) (json.RawMessage, error) {
	var raw []byte
	e := tx.QueryRow(ctx, `SELECT to_jsonb(x) FROM (`+q+`) x`, args...).Scan(&raw)
	return json.RawMessage(raw), e
}
func Exec(ctx context.Context, tx pgx.Tx, q string, args ...any) (any, error) {
	tag, e := tx.Exec(ctx, q, args...)
	if e != nil {
		return nil, e
	}
	if tag.RowsAffected() == 0 {
		return nil, httpx.Conflict("No matching record, or action is not valid in its current state.")
	}
	return map[string]bool{"ok": true}, nil
}
func LockHotel(c context.Context, x pgx.Tx, t, h string) error {
	var id string
	return x.QueryRow(c, `SELECT id::text FROM hotels WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, t, h).Scan(&id)
}

// LockTenant serializes business-wide checks while allowing foreign-key checks.
func LockTenant(c context.Context, x pgx.Tx, t string) error {
	var id string
	return x.QueryRow(c, `SELECT id::text FROM tenants WHERE id=$1 FOR NO KEY UPDATE`, t).Scan(&id)
}
