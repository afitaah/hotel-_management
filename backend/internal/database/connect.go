package database

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func Connect(ctx context.Context, dsn string) (*pgxpool.Pool, error) {
	db, e := pgxpool.New(ctx, dsn)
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
