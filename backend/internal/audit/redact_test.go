package audit

import (
	"encoding/json"
	"testing"
)

func TestRedactDetailMasksGuestPII(t *testing.T) {
	detail := map[string]any{
		"op": "guests",
		"before": map[string]any{
			"name": "Ada", "phone": "0911222333", "email": "ada@example.com", "id_number": "A-1",
		},
		"after": map[string]any{
			"name": "Ada Lovelace", "phone": "0999999999", "email": "", "id_number": "B-2",
		},
		"changed": []any{"name", "phone", "id_number"},
	}
	out := RedactDetail(detail).(map[string]any)
	before := out["before"].(map[string]any)
	after := out["after"].(map[string]any)
	if before["phone"] != "[redacted]" || before["email"] != "[redacted]" || before["id_number"] != "[redacted]" {
		t.Fatalf("before PII not redacted: %#v", before)
	}
	if after["phone"] != "[redacted]" || after["email"] != "" || after["id_number"] != "[redacted]" {
		t.Fatalf("after PII not redacted: %#v", after)
	}
	if after["name"] != "Ada Lovelace" || before["name"] != "Ada" {
		t.Fatalf("non-sensitive fields must remain: %#v %#v", before, after)
	}
}

func TestRedactAuditList(t *testing.T) {
	raw := json.RawMessage(`[{"action":"guests","detail":{"before":{"phone":"123"},"after":{"email":"a@b.c"}}}]`)
	out, err := RedactAuditList(raw)
	if err != nil {
		t.Fatal(err)
	}
	var rows []map[string]any
	if err := json.Unmarshal(out, &rows); err != nil {
		t.Fatal(err)
	}
	detail := rows[0]["detail"].(map[string]any)
	before := detail["before"].(map[string]any)
	after := detail["after"].(map[string]any)
	if before["phone"] != "[redacted]" || after["email"] != "[redacted]" {
		t.Fatalf("list redaction failed: %#v", detail)
	}
}
