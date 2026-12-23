package access

import (
	"crypto/sha256"
	"encoding/hex"
)

func tokenHash(t string) string {
	s := sha256.Sum256([]byte(t))
	return hex.EncodeToString(s[:])
}

const sqlManagementSelect = `
SELECT id::text, tenant_id::text, hotel_id::text
FROM management_sessions
WHERE token_hash=$1
  AND user_id=$2::uuid
  AND EXISTS (SELECT 1 FROM users u JOIN tenants t ON t.id=management_sessions.tenant_id WHERE u.id=$2 AND (u.platform_country IS NULL OR u.platform_country=t.country))
  AND login_session_hash=$3
  AND revoked_at IS NULL
  AND expires_at > now()`

// Inactive hotels remain enterable in management mode so the last property can be reactivated.
const sqlManagementTargetOK = `
SELECT EXISTS(
  SELECT 1
  FROM tenants t
  JOIN hotels h ON h.tenant_id=t.id
  WHERE t.id=$1::uuid AND h.id=$2::uuid AND t.active
)`

const sqlManagementHotelActive = `
SELECT h.active
FROM hotels h
WHERE h.tenant_id=$1::uuid AND h.id=$2::uuid`
