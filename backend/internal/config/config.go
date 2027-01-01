package config

import (
	"bufio"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
)

type Config struct {
	Deployment  Deployment
	DatabaseURL string
	SomaliaURL  string
	Address     string
}

func Load() (Config, error) {
	return load(filepath.Join("..", ".env"))
}

func load(localEnvPath string) (Config, error) {
	c := Config{DatabaseURL: os.Getenv("DATABASE_URL"), Address: os.Getenv("HTTP_ADDR")}
	if os.Getenv("HMS_ENV") == "production" {
		u, err := url.Parse(c.DatabaseURL)
		if err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") || u.Hostname() == "" ||
			u.Query().Get("sslmode") != "verify-full" || os.Getenv("HMS_COUNTRY") == "" {
			return c, errors.New("production requires HMS_COUNTRY and an explicit PostgreSQL URL with sslmode=verify-full")
		}
	}
	c.SomaliaURL = strings.TrimSpace(os.Getenv("HMS_SO_DATABASE_URL"))
	if c.SomaliaURL != "" {
		u, err := url.Parse(c.SomaliaURL)
		if c.DatabaseURL == "" || c.DatabaseURL == c.SomaliaURL || os.Getenv("HMS_COUNTRY") != "ET" || err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") || u.Hostname() == "" || (os.Getenv("HMS_ENV") == "production" && u.Query().Get("sslmode") != "verify-full") {
			return c, errors.New("unified service requires explicit ET and distinct Somalia database URLs with production TLS")
		}
	}
	var err error
	c.Deployment, err = deployment()
	if err != nil {
		return c, err
	}
	defaultAddress := ":8080"
	if c.DatabaseURL == "" {
		password, err := localDBPassword(localEnvPath)
		if err != nil {
			return c, err
		}
		dsn := url.URL{
			Scheme:   "postgres",
			User:     url.UserPassword("hms_app", password),
			Host:     "127.0.0.1:55432",
			Path:     "/hms",
			RawQuery: "sslmode=disable",
		}
		c.DatabaseURL = dsn.String()
		defaultAddress = "127.0.0.1:8080"
	}
	if c.Address == "" {
		c.Address = defaultAddress
	}
	return c, nil
}

func localDBPassword(path string) (string, error) {
	file, err := os.Open(path)
	if errors.Is(err, os.ErrNotExist) {
		return "", errors.New("set DATABASE_URL or create the project .env with HMS_APP_PASSWORD")
	}
	if err != nil {
		return "", fmt.Errorf("open local .env: %w", err)
	}
	defer file.Close()

	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		line := strings.TrimPrefix(scanner.Text(), "\uFEFF")
		key, value, found := strings.Cut(line, "=")
		if found && strings.TrimSpace(key) == "HMS_APP_PASSWORD" {
			if password := strings.TrimSpace(value); password != "" {
				return password, nil
			}
		}
	}
	if err := scanner.Err(); err != nil {
		return "", fmt.Errorf("read local .env: %w", err)
	}
	return "", errors.New("set DATABASE_URL or fill in HMS_APP_PASSWORD in the project .env")
}
