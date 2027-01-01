package database

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func Connect(ctx context.Context, dsn string) (*pgxpool.Pool, error) {
	return open(ctx, dsn, false)
}

// Keep two country pools small when sharing one application instance.
func ConnectSite(ctx context.Context, dsn string) (*pgxpool.Pool, error) {
	return open(ctx, dsn, true)
}
func open(ctx context.Context, dsn string, shared bool) (*pgxpool.Pool, error) {
	cfg, e := pgxpool.ParseConfig(dsn)
	if e != nil {
		return nil, e
	}
	if shared {
		cfg.MaxConns = min(cfg.MaxConns, 4)
		cfg.MinConns = 0
		cfg.MaxConnIdleTime = 2 * time.Minute
	}
	db, e := pgxpool.NewWithConfig(ctx, cfg)
	if e != nil {
		return nil, e
	}
	for i := 0; i < 30; i++ {
		if e = db.Ping(ctx); e == nil {
			return db, nil
		}
		time.Sleep(time.Second)
	}
	db.Close()
	return nil, e
}
