package main

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"hms.local/backend/internal/config"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/reservations"
	"hms.local/backend/internal/server"
)

var web fs.FS

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	ctx := context.Background()
	cfg, e := config.Load()
	if e != nil {
		return e
	}
	if port := os.Getenv("PORT"); port != "" && os.Getenv("HTTP_ADDR") == "" {
		n, err := strconv.Atoi(port)
		if err != nil || n < 1 || n > 65535 {
			return errors.New("invalid PORT")
		}
		cfg.Address = ":" + port
	}
	// Only explicitly configured sites can be mounted. No request supplies a DSN.
	type site struct {
		deployment config.Deployment
		dsn        string
	}
	sites := []site{{cfg.Deployment, cfg.DatabaseURL}}
	if cfg.SomaliaURL != "" {
		sites = append(sites, site{config.Deployment{Country: "SO", Currency: "USD", Zone: "Africa/Mogadishu"}, cfg.SomaliaURL})
	}
	connect := database.Connect
	if len(sites) > 1 {
		connect = database.ConnectSite
	}
	pools := make([]*pgxpool.Pool, 0, len(sites))
	handlers := make([]http.Handler, 0, len(sites))
	for _, site := range sites {
		dsn, cleanup, err := withCA(site.dsn)
		if err != nil {
			return err
		}
		defer cleanup()
		db, err := connect(ctx, dsn)
		if err != nil {
			return errors.New(site.deployment.Country + ": database connection failed, check host, credentials and TLS")
		}
		defer db.Close()
		if err = site.deployment.Check(ctx, db); err != nil {
			return fmt.Errorf("%s: %w", site.deployment.Country, err)
		}
		pools = append(pools, db)
		handler := server.New(db, site.deployment).Handler()
		if web != nil {
			handler, err = server.WithWeb(handler, web)
			if err != nil {
				return err
			}
		}
		handlers = append(handlers, handler)
	}
	// Start workers only after all sites have passed the role and country checks.
	if len(os.Args) == 2 && os.Args[1] == "--renew-once" {
		var failures []error
		for i, db := range pools {
			failures = append(failures, reservations.RenewOverdue(ctx, db, sites[i].deployment.Country))
		}
		return errors.Join(failures...)
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	for i, db := range pools {
		go reservations.RunRenewals(ctx, db, sites[i].deployment.Country)
	}
	handler := handlers[0]
	if len(sites) == 2 {
		handler = server.Unified(handlers[0], handlers[1], pools...)
	}
	srv := &http.Server{Addr: cfg.Address, Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 1 << 20}
	log.Printf("HMS listening on %s (%d site(s))", cfg.Address, len(sites))
	return srv.ListenAndServe()
}

func withCA(dsn string) (string, func(), error) {
	ca := os.Getenv("HMS_DB_CA")
	if ca == "" {
		return dsn, func() {}, nil
	}
	u, err := url.Parse(dsn)
	if err != nil || u.Query().Get("sslmode") != "verify-full" {
		return "", nil, errors.New("HMS_DB_CA requires verified PostgreSQL TLS")
	}
	f, err := os.CreateTemp("", "hotelhub-ca-*.crt")
	if err != nil {
		return "", nil, errors.New("cannot create CA file")
	}
	cleanup := func() { os.Remove(f.Name()) }
	_, err = f.WriteString(ca)
	if f.Close() != nil || err != nil {
		cleanup()
		return "", nil, errors.New("cannot write CA file")
	}
	q := u.Query()
	q.Set("sslrootcert", f.Name())
	u.RawQuery = q.Encode()
	return u.String(), cleanup, nil
}
