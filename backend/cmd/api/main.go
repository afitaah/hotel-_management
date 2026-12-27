package main

import (
	"context"
	"io/fs"
	"log"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"time"

	"hms.local/backend/internal/config"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/reservations"
	"hms.local/backend/internal/server"
)

var web fs.FS

func main() {
	ctx := context.Background()
	cfg, e := config.Load()
	if e != nil {
		log.Fatal(e)
	}
	// The managed PostgreSQL CA is public certificate data supplied at runtime.
	// Keep credentials and certificates out of both the image and build context.
	if ca := os.Getenv("HMS_DB_CA"); ca != "" {
		u, err := url.Parse(cfg.DatabaseURL)
		if err != nil || u.Query().Get("sslmode") != "verify-full" {
			log.Fatal("HMS_DB_CA requires verified PostgreSQL TLS")
		}
		f, err := os.CreateTemp("", "hotelhub-ca-*.crt")
		if err != nil {
			log.Fatal("cannot create CA file")
		}
		defer os.Remove(f.Name())
		_, err = f.WriteString(ca)
		if f.Close() != nil || err != nil {
			log.Fatal("cannot write CA file")
		}
		q := u.Query()
		q.Set("sslrootcert", f.Name())
		u.RawQuery = q.Encode()
		cfg.DatabaseURL = u.String()
	}
	db, e := database.Connect(ctx, cfg.DatabaseURL)
	if e != nil {
		log.Fatal("database connection failed, check the private host, role, password and TLS settings")
	}
	defer db.Close()
	if e = cfg.Deployment.Check(ctx, db); e != nil {
		log.Fatal(e)
	}
	if len(os.Args) == 2 && os.Args[1] == "--renew-once" {
		if err := reservations.RenewOverdue(ctx, db, cfg.Deployment.Country); err != nil {
			log.Fatal(err)
		}
		return
	}
	go reservations.RunRenewals(ctx, db, cfg.Deployment.Country)
	a := server.New(db, cfg.Deployment)
	handler := a.Handler()
	if web != nil {
		handler, e = server.WithWeb(handler, web)
		if e != nil {
			log.Fatal(e)
		}
	}
	if port := os.Getenv("PORT"); port != "" && os.Getenv("HTTP_ADDR") == "" {
		n, err := strconv.Atoi(port)
		if err != nil || n < 1 || n > 65535 {
			log.Fatal("invalid PORT")
		}
		cfg.Address = ":" + port
	}
	srv := &http.Server{Addr: cfg.Address, Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 1 << 20}
	log.Printf("HMS API listening on %s", cfg.Address)
	log.Fatal(srv.ListenAndServe())
}
