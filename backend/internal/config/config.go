package config

import (
	"errors"
	"os"
)

type Config struct {
	DatabaseURL string
	Address     string
}

func Load() (Config, error) {
	c := Config{DatabaseURL: os.Getenv("DATABASE_URL"), Address: os.Getenv("HTTP_ADDR")}
	if c.Address == "" {
		c.Address = ":8080"
	}
	if c.DatabaseURL == "" {
		return c, errors.New("DATABASE_URL required")
	}
	return c, nil
}
