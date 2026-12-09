package config

import "testing"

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
