package config

import (
	"context"
	"errors"
	"os"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/text/currency"
	"golang.org/x/text/language"
)

// Deployment is server configuration. Browser requests cannot switch it.
type Deployment struct {
	Revision int    `json:"revision,omitempty"`
	Country  string `json:"-"`
	Currency string `json:"currency"`
	Zone     string `json:"timezone"`
}

func deployment() (Deployment, error) {
	d := Deployment{
		Country:  strings.ToUpper(strings.TrimSpace(os.Getenv("HMS_COUNTRY"))),
		Currency: strings.ToUpper(strings.TrimSpace(os.Getenv("HMS_CURRENCY"))),
		Zone:     strings.TrimSpace(os.Getenv("HMS_TIMEZONE")),
	}
	if d.Country == "" {
		d.Country = "ET"
	}
	r, err := language.ParseRegion(d.Country)
	if err != nil || len(d.Country) != 2 || r.String() != d.Country || !r.IsCountry() || r.IsPrivateUse() || r.Canonicalize() != r {
		return d, errors.New("invalid HMS_COUNTRY")
	}
	if d.Currency == "" {
		if unit, ok := currency.FromRegion(r); ok {
			d.Currency = unit.String()
		}
	}
	unit, err := currency.ParseISO(d.Currency)
	if err != nil || unit.String() != d.Currency || d.Currency == "XXX" || d.Currency == "XTS" {
		return d, errors.New("set a valid HMS_CURRENCY")
	}
	if d.Zone == "" {
		d.Zone = map[string]string{"ET": "Africa/Addis_Ababa", "SO": "Africa/Mogadishu", "KE": "Africa/Nairobi", "DJ": "Africa/Djibouti", "UG": "Africa/Kampala", "TZ": "Africa/Dar_es_Salaam"}[d.Country]
	}
	if d.Zone == "" {
		return d, errors.New("set HMS_TIMEZONE for this installation")
	}
	return d, nil
}

// Refuse a mismatched database before serving login, documents or hotel data.
func (d Deployment) Check(ctx context.Context, db *pgxpool.Pool) error {
	var validZone, mismatch bool
	err := db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=$1),
 EXISTS(SELECT 1 FROM tenants WHERE country IS DISTINCT FROM $2)`, d.Zone, d.Country).Scan(&validZone, &mismatch)
	if err != nil {
		return err
	}
	if !validZone {
		return errors.New("invalid HMS_TIMEZONE")
	}
	if mismatch {
		return errors.New("database does not match HMS_COUNTRY, check DATABASE_URL before starting")
	}
	return nil
}
