package request

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"

	"hms.local/backend/internal/httpx"
)

type Input map[string]json.RawMessage

func (b Input) S(k string) string {
	var v string
	_ = json.Unmarshal(b[k], &v)
	return strings.TrimSpace(v)
}
func (b Input) N(k string) string {
	if v := b.S(k); v != "" {
		return v
	}
	return string(b[k])
}
func (b Input) B(k string) bool     { var v bool; _ = json.Unmarshal(b[k], &v); return v }
func (b Input) A(k string) []string { var v []string; _ = json.Unmarshal(b[k], &v); return v }

func (b Input) Offset() int {
	offset, err := strconv.Atoi(b.S("offset"))
	if err != nil || offset < 0 {
		return 0
	}
	return offset
}

func Body(w http.ResponseWriter, r *http.Request) (Input, error) {
	b := Input{}
	if r.Method == "GET" {
		for k, vals := range r.URL.Query() {
			if len(vals) == 0 {
				continue
			}
			raw, _ := json.Marshal(vals[0])
			b[k] = raw
		}
		return b, nil
	}
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	if e := json.NewDecoder(r.Body).Decode(&b); e != nil {
		return nil, httpx.Bad("Invalid JSON request.")
	}
	return b, nil
}
