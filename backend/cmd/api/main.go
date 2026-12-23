package main

import (
	"context"
	"log"
	"net/http"
	"time"

	"hms.local/backend/internal/config"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/server"
)

func main() {
	ctx := context.Background()
	cfg, e := config.Load()
	if e != nil {
		log.Fatal(e)
	}
	db, e := database.Connect(ctx, cfg.DatabaseURL)
	if e != nil {
		log.Fatal(e)
	}
	defer db.Close()
	if e = cfg.Deployment.Check(ctx, db); e != nil {
		log.Fatal(e)
	}
	a := server.New(db, cfg.Deployment)
	srv := &http.Server{Addr: cfg.Address, Handler: a.Handler(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 1 << 20}
	log.Printf("HMS API listening on %s", cfg.Address)
	log.Fatal(srv.ListenAndServe())
}
