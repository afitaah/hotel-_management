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
SELECT managed_tenant::text, managed_hotel::text FROM sessions s
WHERE management_hash=$1 AND user_id=$2::uuid AND token_hash=$3
 AND management_until>clock_timestamp() AND expires_at>clock_timestamp()
 AND last_seen_at>clock_timestamp()-interval '30 minutes'
 AND created_at>clock_timestamp()-interval '8 hours'
 AND EXISTS (SELECT FROM users u JOIN tenants t ON t.id=s.managed_tenant
   WHERE u.id=s.user_id AND u.active AND u.platform_admin AND (u.platform_country IS NULL OR u.platform_country=t.country))
 FOR SHARE OF s`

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
