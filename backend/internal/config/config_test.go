package config

import (
	"net/url"
	"os"
	"path/filepath"
	"testing"
)

func TestProductionRequiresExplicitSiteAndTLS(t *testing.T) {
	t.Setenv("HMS_ENV", "production")
	t.Setenv("HMS_COUNTRY", "ET")
	for _, dsn := range []string{"", "postgres://localhost/hotel", "postgres://localhost/hotel?sslmode=disable"} {
		t.Setenv("DATABASE_URL", dsn)
		if _, err := load("missing.env"); err == nil {
			t.Fatal("accepted unsafe production settings")
		}
	}
	t.Setenv("DATABASE_URL", "postgres://hms_app@db.example.org/hotel?sslmode=verify-full")
	if _, err := load("missing.env"); err != nil {
		t.Fatal(err)
	}
	t.Setenv("HMS_COUNTRY", "")
	if _, err := load("missing.env"); err == nil {
		t.Fatal("accepted missing production country")
	}
}

func TestLoad(t *testing.T) {
	t.Setenv("DATABASE_URL", "")
	if _, err := Load(); err == nil {
		t.Fatal("missing database URL must fail")
	}
	t.Setenv("DATABASE_URL", "postgres://example")
	t.Setenv("HTTP_ADDR", "")
	c, err := Load()
	if err != nil || c.Address != ":8080" {
		t.Fatalf("unexpected config: %v %v", c, err)
	}
	t.Setenv("HTTP_ADDR", ":9000")
	c, err = Load()
	if err != nil || c.Address != ":9000" {
		t.Fatalf("unexpected config: %v %v", c, err)
	}
}

func TestLoadLocalDatabase(t *testing.T) {
	t.Setenv("DATABASE_URL", "")
	t.Setenv("HTTP_ADDR", "")
	path := filepath.Join(t.TempDir(), ".env")
	if err := os.WriteFile(path, []byte("# Local settings\r\nHMS_APP_PASSWORD = example@pass#word\r\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	cfg, err := load(path)
	if err != nil {
		t.Fatal(err)
	}
	dsn, err := url.Parse(cfg.DatabaseURL)
	if err != nil {
		t.Fatal("local database URL is invalid")
	}
	password, _ := dsn.User.Password()
	if dsn.User.Username() != "hms_app" || password != "example@pass#word" ||
		dsn.Host != "127.0.0.1:55432" || dsn.Path != "/hms" ||
		dsn.Query().Get("sslmode") != "disable" || cfg.Address != "127.0.0.1:8080" {
		t.Fatal("local database settings did not match the Windows setup")
	}

	t.Setenv("DATABASE_URL", "postgres://example")
	t.Setenv("HTTP_ADDR", ":9000")
	cfg, err = load(path)
	if err != nil || cfg.DatabaseURL != "postgres://example" || cfg.Address != ":9000" {
		t.Fatal("explicit environment settings must take precedence")
	}
}

func TestUnifiedProduction(t *testing.T) {
	const primary = "postgres://hms_app@db/hms?sslmode=verify-full"
	const secondary = "postgres://hms_so@db/hms?sslmode=verify-full"
	t.Setenv("HMS_ENV", "production")
	t.Setenv("DATABASE_URL", primary)
	t.Setenv("HMS_COUNTRY", "ET")
	for _, bad := range []string{primary, "postgres://hms_so@db/hms?sslmode=disable", "invalid"} {
		t.Setenv("HMS_SO_DATABASE_URL", bad)
		if _, err := Load(); err == nil {
			t.Fatal("accepted invalid secondary configuration")
		}
	}
	t.Setenv("HMS_SO_DATABASE_URL", secondary)
	if cfg, err := Load(); err != nil || cfg.SomaliaURL != secondary {
		t.Fatal("valid unified configuration rejected", err)
	}
	t.Setenv("HMS_COUNTRY", "SO")
	if _, err := Load(); err == nil {
		t.Fatal("expected ET primary")
	}
	t.Setenv("HMS_SO_DATABASE_URL", "")
	if _, err := Load(); err != nil {
		t.Fatal("standalone SO rejected", err)
	}
}
