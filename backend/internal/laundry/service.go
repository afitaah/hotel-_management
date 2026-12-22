package laundry

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

var (
	serviceCode  = regexp.MustCompile(`^[A-Z0-9][A-Z0-9_-]{0,23}$`)
	servicePrice = regexp.MustCompile(`^[0-9]{1,12}(\.[0-9]{1,2})?$`)
)

func GetServices(ctx context.Context, tx pgx.Tx, s access.Scope, _ string, _ request.Input) (any, error) {
	return database.List(ctx, tx, sqlServices+` ORDER BY active DESC, name, code`, s.Tenant, s.Hotel)
}

func CreateService(ctx context.Context, tx pgx.Tx, s access.Scope, _ string, b request.Input) (any, error) {
	code := strings.ToUpper(b.S("code"))
	if !serviceCode.MatchString(code) {
		return nil, httpx.Bad("Use a service code of up to 24 letters, numbers, hyphens or underscores, starting with a letter or number.")
	}
	name, unit, price, err := serviceDetails(b)
	if err != nil {
		return nil, err
	}
	if err := lockActiveHotel(ctx, tx, s); err != nil {
		return nil, err
	}
	result, err := serviceResult(tx.QueryRow(ctx, sqlCreateService, s.Tenant, s.Hotel, code, name, unit, price), nil)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, httpx.Conflict("This hotel already has a laundry service with that code.")
	}
	return result, err
}

func UpdateService(ctx context.Context, tx pgx.Tx, s access.Scope, _ string, b request.Input) (any, error) {
	name, unit, price, err := serviceDetails(b)
	if err != nil {
		return nil, err
	}
	id, before, err := serviceBefore(ctx, tx, s, b)
	if err != nil {
		return nil, err
	}
	return serviceResult(tx.QueryRow(ctx, sqlUpdateService, s.Tenant, s.Hotel, id, name, unit, price), before)
}

func SetServiceStatus(ctx context.Context, tx pgx.Tx, s access.Scope, _ string, b request.Input) (any, error) {
	active := string(b["active"])
	if active != "true" && active != "false" {
		return nil, httpx.Bad("Choose whether the laundry service is active.")
	}
	id, before, err := serviceBefore(ctx, tx, s, b)
	if err != nil {
		return nil, err
	}
	return serviceResult(tx.QueryRow(ctx, sqlSetServiceStatus, s.Tenant, s.Hotel, id, active == "true"), before)
}

func serviceDetails(b request.Input) (name, unit, price string, err error) {
	name = b.S("name")
	if name == "" || utf8.RuneCountInString(name) > 100 {
		return "", "", "", httpx.Bad("Enter a service name of up to 100 characters.")
	}
	unit = b.S("unit")
	if unit != "ITEM" && unit != "KG" && unit != "LOAD" {
		return "", "", "", httpx.Bad("Choose a price per item, kilogram or load.")
	}
	price = b.N("price")
	if !servicePrice.MatchString(price) {
		return "", "", "", httpx.Bad("Enter a price of zero or more using up to 12 digits and 2 decimal places.")
	}
	return name, unit, price, nil
}

func lockActiveHotel(ctx context.Context, tx pgx.Tx, s access.Scope) error {
	if err := database.LockHotel(ctx, tx, s.Tenant, s.Hotel); err != nil {
		return err
	}
	var active bool
	if err := tx.QueryRow(ctx, `SELECT active FROM hotels WHERE tenant_id=$1 AND id=$2`, s.Tenant, s.Hotel).Scan(&active); err != nil {
		return err
	}
	if !active {
		return httpx.Problem{Code: 403, Message: "Reactivate this hotel before changing laundry services."}
	}
	return nil
}

func serviceBefore(ctx context.Context, tx pgx.Tx, s access.Scope, b request.Input) (pgtype.UUID, json.RawMessage, error) {
	var id pgtype.UUID
	if err := id.Scan(b.S("id")); err != nil || !id.Valid {
		return id, nil, httpx.Bad("Select a laundry service.")
	}
	expected, err := strconv.ParseInt(b.N("version"), 10, 64)
	if err != nil || expected < 1 {
		return id, nil, httpx.Bad("Reload this laundry service and try again.")
	}
	if err := lockActiveHotel(ctx, tx, s); err != nil {
		return id, nil, err
	}
	var version int64
	var before json.RawMessage
	if err := tx.QueryRow(ctx, sqlServiceBefore, s.Tenant, s.Hotel, id).Scan(&version, &before); err != nil {
		return id, nil, err
	}
	if version != expected {
		return id, nil, httpx.Conflict("This service has changed. Reload it before saving.")
	}
	return id, before, nil
}

func serviceResult(row pgx.Row, before json.RawMessage) (any, error) {
	var id, code string
	var after json.RawMessage
	if err := row.Scan(&id, &code, &after); err != nil {
		return nil, err
	}
	return map[string]any{"id": id, "reference": code, "before": before, "after": after}, nil
}
