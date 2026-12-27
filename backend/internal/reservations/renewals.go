package reservations

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
)

// Each process may run this loop. The same hotel lock serializes checkout,
// manual changes, night audit and concurrent workers.
func RunRenewals(ctx context.Context, db *pgxpool.Pool, country string) {
	for {
		if err := RenewOverdue(ctx, db, country); err != nil {
			slog.Error("flexible stay scan incomplete", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(5 * time.Minute):
		}
	}
}

type dueStay struct{ Hotel, ID string }

const overdue = ` FROM reservations b JOIN hotels h ON h.id=b.hotel_id AND h.tenant_id=b.tenant_id
 JOIN tenants t ON t.id=h.tenant_id
 WHERE b.tenant_id=$1 AND t.country=$2 AND t.active AND h.active
 AND b.status='CHECKED_IN' AND b.flexible AND b.departure < (now() AT TIME ZONE t.timezone)::date`

func RenewOverdue(ctx context.Context, db *pgxpool.Pool, country string) error {
	rows, err := db.Query(ctx, "SELECT id::text FROM tenants WHERE active AND country=$1 ORDER BY id", country)
	if err != nil {
		return err
	}
	tenants, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	var failed error
	for _, tenant := range tenants {
		var due []dueStay
		err = scopedRenewal(ctx, db, tenant, func(c context.Context, tx pgx.Tx) error {
			rows, e := tx.Query(c, "SELECT b.hotel_id::text,b.id::text"+overdue+" ORDER BY b.hotel_id,b.id", tenant, country)
			if e != nil {
				return e
			}
			due, e = pgx.CollectRows(rows, pgx.RowToStructByPos[dueStay])
			return e
		})
		if err != nil {
			failed = err
			continue
		}
		for _, stay := range due {
			err = scopedRenewal(ctx, db, tenant, func(c context.Context, tx pgx.Tx) error {
				return catchUp(c, tx, tenant, country, stay)
			})
			if err != nil {
				slog.Error("flexible renewal failed", "hotel", stay.Hotel, "stay", stay.ID, "error", err)
				failed = err
			}
		}
	}
	return failed
}

func scopedRenewal(ctx context.Context, db *pgxpool.Pool, tenant string, fn func(context.Context, pgx.Tx) error) error {
	c, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	return pgx.BeginFunc(c, db, func(tx pgx.Tx) error {
		if err := database.SetTenant(c, tx, tenant); err != nil {
			return err
		}
		return fn(c, tx)
	})
}

func catchUp(ctx context.Context, tx pgx.Tx, tenant, country string, stay dueStay) error {
	s := access.Scope{Tenant: tenant, Hotel: stay.Hotel}
	if err := database.LockHotel(ctx, tx, tenant, stay.Hotel); err != nil {
		return err
	}
	// Bound each lock hold. Further missed nights resume on the next pass.
	for i := 0; i < 31; i++ {
		var old, next, key, quote string
		err := tx.QueryRow(ctx, `SELECT b.departure::text,(b.departure+1)::text,gen_random_uuid()::text`+
			overdue+" AND b.hotel_id=$3 AND b.id=$4", tenant, country, stay.Hotel, stay.ID).Scan(&old, &next, &key)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		err = tx.QueryRow(ctx, extensionQuote, tenant, stay.Hotel, stay.ID, old, next).Scan(&quote)
		if errors.Is(err, pgx.ErrNoRows) {
			slog.Warn("flexible stay blocked", "hotel", stay.Hotel, "stay", stay.ID, "departure", old)
			return nil // Keep earlier valid nights. Never displace a booking.
		}
		if err != nil {
			return err
		}
		if i == 0 {
			// Both history and ledger require an actor. Never attribute an
			// unattended charge to a staff member or create a usable login.
			email := "renewals-" + country + "@system.invalid"
			_, err = tx.Exec(ctx, `INSERT INTO users(email,name,password_hash,active)
 VALUES(lower($1),'Automatic renewal','!',false) ON CONFLICT(email) DO NOTHING`, email)
			if err != nil {
				return err
			}
			err = tx.QueryRow(ctx, `SELECT id::text FROM users WHERE email=lower($1)
 AND NOT active AND NOT platform_admin AND password_hash='!' AND name='Automatic renewal'`, email).Scan(&s.User.ID)
			if err != nil {
				return err
			}
		}
		if _, err = saveExtension(ctx, tx, s, stay.ID, old, next, key, quote, quote, true); err != nil {
			return err
		}
	}
	return nil
}
