package auth

// SQL statements for this domain. Parameters are bound through pgx.
const sqlIdentitySelect = `SELECT u.id::text,u.name,u.platform_admin,u.must_change_password FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND s.last_seen_at>now()-interval '30 minutes' AND s.created_at>now()-interval '8 hours' AND u.active`

const sqlIdentityTouch = `UPDATE sessions SET last_seen_at=now(),
 managed_tenant=CASE WHEN management_until>now() THEN managed_tenant END,
 managed_hotel=CASE WHEN management_until>now() THEN managed_hotel END,
 management_hash=CASE WHEN management_until>now() THEN management_hash END,
 management_until=CASE WHEN management_until>now() THEN management_until END WHERE token_hash=$1 AND expires_at>now() AND last_seen_at>now()-interval '30 minutes' AND created_at>now()-interval '8 hours'`

const sqlLoginSelect = `SELECT id::text,name,platform_admin,mfa_enabled,must_change_password
FROM users WHERE email=$1 AND active AND password_hash=crypt($2,password_hash)
FOR NO KEY UPDATE`

const sqlLoginInsert = `INSERT INTO sessions(token_hash,user_id,expires_at,last_seen_at,created_at) VALUES($1,$2,now()+interval '8 hours',now(),now())`

const sqlWorkspacesSelect = `SELECT t.id::text,t.name FROM memberships m JOIN users u ON u.id=m.user_id JOIN tenants t ON t.id=m.tenant_id AND (u.platform_country IS NULL OR u.platform_country=t.country) WHERE m.user_id=$1 AND m.active AND t.active ORDER BY t.name`

const sqlWorkspacesSelect2 = `SELECT h.id,h.name,h.code FROM hotels h WHERE h.tenant_id=$1 AND h.active AND EXISTS(SELECT 1 FROM assignments a WHERE a.tenant_id=h.tenant_id AND a.user_id=$2 AND (a.hotel_id IS NULL OR a.hotel_id=h.id)) ORDER BY h.name`

const sqlLogoutDelete = `DELETE FROM sessions WHERE token_hash=$1`

const sqlMfaChallengeInsert = `INSERT INTO mfa_challenges(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '10 minutes')`

const sqlMfaChallengeSelect = `SELECT u.id::text,u.name,u.platform_admin,u.must_change_password,u.mfa_secret
FROM mfa_challenges c JOIN users u ON u.id=c.user_id
WHERE c.token_hash=$1 AND c.expires_at>clock_timestamp() AND u.active AND u.mfa_enabled AND u.mfa_secret<>''
FOR NO KEY UPDATE OF u`

const sqlMfaChallengeConsume = `DELETE FROM mfa_challenges WHERE token_hash=$1 AND expires_at>clock_timestamp()`

const sqlPasswordResetInsert = `INSERT INTO password_resets(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '30 minutes')`

const sqlPasswordResetFindUser = `SELECT id::text,email FROM users WHERE email=$1 AND active`

const accountSecurityColumns = `u.mfa_enabled, (NOT u.mfa_enabled AND u.mfa_secret<>''), u.must_change_password`

const sqlLockResetAccount = `SELECT u.id::text,` + accountSecurityColumns + `
FROM password_resets r JOIN users u ON u.id=r.user_id
WHERE r.token_hash=$1 AND r.used_at IS NULL AND r.expires_at>clock_timestamp() AND u.active
FOR NO KEY UPDATE OF u`

const sqlPasswordResetConsume = `UPDATE password_resets SET used_at=clock_timestamp()
WHERE token_hash=$1 AND user_id=$2 AND used_at IS NULL AND expires_at>clock_timestamp()`

const sqlResetPassword = `UPDATE users SET password_hash=crypt($2,gen_salt('bf',12)),
  must_change_password=false, mfa_secret=CASE WHEN mfa_enabled THEN mfa_secret ELSE '' END
WHERE id=$1`

const sqlAccountSecurityLock = `SELECT ` + accountSecurityColumns + `
FROM users u WHERE u.id=$1 AND u.active FOR NO KEY UPDATE OF u`

const sqlAccountSessionStillActive = `SELECT EXISTS (
  SELECT 1 FROM sessions WHERE user_id=$1 AND token_hash=$2 AND expires_at>clock_timestamp()
  AND last_seen_at>clock_timestamp()-interval '30 minutes' AND created_at>clock_timestamp()-interval '8 hours'
)`

// Keep the current session on an authenticated password change. Recovery keeps none.
const sqlRevokeCredentialAccess = `WITH revoked_sessions AS (
  DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2
), revoked_challenges AS (
  DELETE FROM mfa_challenges WHERE user_id=$1
)
DELETE FROM password_resets WHERE user_id=$1 AND used_at IS NULL`

const sqlPasswordResetDiscard = `DELETE FROM password_resets WHERE token_hash=$1 AND used_at IS NULL`

const sqlQueueLocalPasswordReset = `WITH issued AS (
  INSERT INTO password_resets(token_hash,user_id,expires_at)
  VALUES($1,$2,now()+interval '30 minutes') RETURNING 1
)
INSERT INTO mail_outbox(to_email,subject,body,kind)
SELECT $3,$4,$5,'password_reset_local' FROM issued`

const sqlLogPasswordResetDelivery = `INSERT INTO mail_outbox(to_email,subject,body,kind)
VALUES($1,$2,'','password_reset_delivered')`

const sqlChangePassword = `UPDATE users SET password_hash=crypt($2,gen_salt('bf',12)),must_change_password=false WHERE id=$1 AND password_hash=crypt($3,password_hash) RETURNING id::text`

// Begin MFA enrollment: store secret but keep mfa_enabled false until a valid TOTP is confirmed.
const sqlBeginMfa = `UPDATE users SET mfa_secret=$2,mfa_pin_hash='' WHERE id=$1 AND mfa_enabled=false RETURNING email`

const sqlPendingMfaSecret = `SELECT mfa_secret FROM users WHERE id=$1 AND active AND mfa_enabled=false AND mfa_secret<>''`

const sqlConfirmMfa = `UPDATE users SET mfa_enabled=true WHERE id=$1 AND mfa_enabled=false AND mfa_secret<>'' RETURNING id::text`

const sqlCancelPendingMfa = `UPDATE users SET mfa_secret='',mfa_pin_hash='' WHERE id=$1 AND mfa_enabled=false AND mfa_secret<>'' RETURNING id::text`

const sqlDisableMfa = `UPDATE users SET mfa_enabled=false,mfa_secret='',mfa_pin_hash='' WHERE id=$1 AND password_hash=crypt($2,password_hash) RETURNING id::text`

const sqlRevokeMfaChallenges = `DELETE FROM mfa_challenges WHERE user_id=$1`

const sqlAccountProfile = `SELECT id::text,name,email,platform_admin,mfa_enabled,mfa_secret<>'',must_change_password FROM users WHERE id=$1`
