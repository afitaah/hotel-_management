package audit

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"

	"github.com/jackc/pgx/v5"

	"hms.local/backend/internal/access"
	"hms.local/backend/internal/database"
	"hms.local/backend/internal/httpx"
	"hms.local/backend/internal/request"
)

func GetAudit(c context.Context, x pgx.Tx, s access.Scope, op string, b request.Input) (any, error) {
	platform := s.Mode == access.ModePlatformManagement
	companyWide := !platform && access.PermissionTenantWide(s, "audit.view")
	raw, err := database.List(c, x, sqlGetAuditSelect, s.Tenant, s.Hotel, companyWide, platform)
	if err != nil {
		return nil, err
	}
	return RedactAuditList(raw)
}

type Event struct {
	Tenant string
	Hotel  string
	Actor  string
	Mode   string
	Action string
	Target string
	Reason string
	Detail map[string]any
}

func Write(c context.Context, x pgx.Tx, event Event) error {
	detail := event.Detail
	if detail == nil {
		detail = map[string]any{}
	}
	raw, err := json.Marshal(detail)
	if err != nil {
		return err
	}
	// Normalize typed snapshots so redaction reaches nested lists and objects.
	var normalized map[string]any
	if err := json.Unmarshal(raw, &normalized); err != nil {
		return err
	}
	raw, err = json.Marshal(RedactDetail(normalized))
	if err != nil {
		return err
	}
	_, err = x.Exec(c, sqlWrite, event.Tenant, event.Actor, event.Action, event.Target,
		event.Hotel, event.Mode, string(raw), event.Reason, request.ID(c))
	return err
}

// LogDenied keeps authorization failures in protected server logs.
func LogDenied(c context.Context, err error, event Event) {
	var problem httpx.Problem
	if !errors.As(err, &problem) || (problem.Code != http.StatusUnauthorized && problem.Code != http.StatusForbidden) {
		return
	}
	slog.WarnContext(c, "request denied", "request_id", request.ID(c), "actor_id", event.Actor,
		"mode", event.Mode, "tenant_id", event.Tenant, "hotel_id", event.Hotel, "action", event.Action,
		"result", "denied", "status", problem.Code)
}
