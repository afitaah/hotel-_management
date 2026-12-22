package audit

import (
	"encoding/json"
	"strings"
)

var sensitiveGuestFields = map[string]bool{
	"phone":            true,
	"email":            true,
	"id_number":        true,
	"password":         true,
	"token":            true,
	"management_token": true,
	"session_token":    true,
	"mfa_secret":       true,
}

// RedactDetail removes or masks guest PII keys anywhere in an audit detail payload.
func RedactDetail(detail any) any {
	switch v := detail.(type) {
	case map[string]any:
		out := make(map[string]any, len(v))
		for key, val := range v {
			lk := strings.ToLower(key)
			if sensitiveGuestFields[lk] {
				out[key] = redactSensitiveValue(val)
				continue
			}
			out[key] = RedactDetail(val)
		}
		return out
	case []any:
		out := make([]any, len(v))
		for i, item := range v {
			out[i] = RedactDetail(item)
		}
		return out
	default:
		return detail
	}
}

func redactSensitiveValue(v any) any {
	switch t := v.(type) {
	case nil:
		return nil
	case string:
		if strings.TrimSpace(t) == "" {
			return ""
		}
		return "[redacted]"
	default:
		return "[redacted]"
	}
}

// RedactAuditList masks sensitive fields inside each row's detail JSON.
func RedactAuditList(raw json.RawMessage) (json.RawMessage, error) {
	if len(raw) == 0 || string(raw) == "null" {
		return json.RawMessage("[]"), nil
	}
	var rows []map[string]any
	if err := json.Unmarshal(raw, &rows); err != nil {
		return nil, err
	}
	for _, row := range rows {
		if detail, ok := row["detail"]; ok && detail != nil {
			row["detail"] = RedactDetail(detail)
		}
	}
	return json.Marshal(rows)
}
