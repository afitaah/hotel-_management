# Read local password-reset messages from the mail_outbox table.
# Intended for authorized developers on disposable local environments only.
# Requires Docker Compose db service and HMS_MAIL_DRIVER=outbox.
param(
    [string]$Email = "",
    [int]$Limit = 5
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not (Test-Path .env)) {
    Write-Error "Missing .env in project root."
}

$limit = [Math]::Max(1, [Math]::Min($Limit, 50))
$sql = if ($Email) {
    $safe = $Email.ToLowerInvariant().Replace("'", "''")
    @"
SELECT id, to_email, subject, created_at, body
FROM mail_outbox
WHERE kind = 'password_reset_local' AND created_at > now() - interval '30 minutes'
  AND to_email = '$safe'
ORDER BY created_at DESC
LIMIT $limit;
"@
} else {
    @"
SELECT id, to_email, subject, created_at, body
FROM mail_outbox
WHERE kind = 'password_reset_local' AND created_at > now() - interval '30 minutes'
ORDER BY created_at DESC
LIMIT $limit;
"@
}

Write-Host "Reading mail_outbox via docker compose (local developer tool)..."
docker compose exec -T db psql -U hms_owner -d hms -c $sql
