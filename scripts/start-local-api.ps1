$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/local-environment.ps1"

$savedDatabaseUrl = $env:DATABASE_URL
$savedAddress = $env:HTTP_ADDR
$password = [uri]::EscapeDataString($localSettings.HMS_APP_PASSWORD)
$env:DATABASE_URL = "postgres://hms_app:${password}@127.0.0.1:55432/hms?sslmode=disable"
$env:HTTP_ADDR = '127.0.0.1:8080'
Push-Location (Join-Path $projectRoot 'backend')
try {
    go run -mod=mod ./cmd/api
    if ($LASTEXITCODE) { throw 'The local HotelHub API stopped with an error.' }
} finally {
    Pop-Location
    $env:DATABASE_URL = $savedDatabaseUrl
    $env:HTTP_ADDR = $savedAddress
}
