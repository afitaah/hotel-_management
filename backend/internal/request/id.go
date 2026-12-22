package request

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"net/http"

	"hms.local/backend/internal/httpx"
)

type requestIDKey struct{}

const IDHeader = "X-Request-ID"

func WithID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var entropy [16]byte
		if _, err := rand.Read(entropy[:]); err != nil {
			httpx.Fail(w, err)
			return
		}
		id := hex.EncodeToString(entropy[:])
		w.Header().Set(IDHeader, id)
		ctx := context.WithValue(r.Context(), requestIDKey{}, id)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func ID(ctx context.Context) string {
	id, _ := ctx.Value(requestIDKey{}).(string)
	return id
}
