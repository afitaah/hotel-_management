param([switch]$Control, [string]$Country)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/local-environment.ps1"
Set-Location -LiteralPath $projectRoot
$local = Join-Path $projectRoot '.local'
if (!$Control -and $Country -cnotmatch '^[A-Z]{2}$') {throw 'Pass the two uppercase letters shown in Super Admin.'}
if (!(Test-Path -LiteralPath "$local/postgres/PG_VERSION")) {throw 'Initialize the local sites first.'}
pg_isready -q -h 127.0.0.1 -p 55432 -U hms_owner -d hms
if ($LASTEXITCODE) {
    pg_ctl start -D "$local/postgres" -l "$local/postgres.log" -o '-h 127.0.0.1 -p 55432' -w
    if ($LASTEXITCODE) {throw 'Cannot start PostgreSQL.'}
}
function Backup-HotelDatabase {
    $file = Join-Path $local "before-platform-$(Get-Date -Format yyyyMMdd-HHmmss).dump"
    pg_dump -w -h 127.0.0.1 -p 55432 -U hms_owner -d hms -Fc -f $file
    if ($LASTEXITCODE) {throw 'Backup failed.'}
    pg_restore -l $file | Out-Null
    if ($LASTEXITCODE) {throw 'Backup verification failed.'}
}
function Initialize-LocalKey([string]$Path) {
    if (!(Test-Path -LiteralPath $Path)) {
        Set-Content -LiteralPath $Path -Value ([guid]::NewGuid().ToString('N')) -Encoding ascii -NoNewline
    }
    return (Get-Content -LiteralPath $Path -Raw).Trim()
}
function Test-SitePort([int]$Port) {
    $client = [System.Net.Sockets.TcpClient]::new()
    try { $client.Connect('127.0.0.1',$Port); return $true }
    catch { return $false }
    finally { $client.Dispose() }
}
$db = '-X','-w','-h','127.0.0.1','-p','55432','-U','hms_owner','-d','hms','-v','ON_ERROR_STOP=1'
$env:PGPASSWORD = $localSettings.POSTGRES_PASSWORD
try {
    if ($Control) {
        $keyFile = "$local/control-db.key"
        $ready = psql @db -Atc "SELECT to_regnamespace('control') IS NOT NULL"
        if ($LASTEXITCODE) {throw 'Cannot inspect the control schema.'}
        if ($ready -eq 'f') {
            Backup-HotelDatabase
            $env:HMS_CONTROL_KEY = Initialize-LocalKey $keyFile
            $env:HMS_CONTROL_INITIAL = Initialize-LocalKey "$local/super-admin-password.txt"
            psql @db -q -1 -f db/25-control.sql
            if ($LASTEXITCODE) {throw 'Control bootstrap rolled back.'}
        }
        $role = 'hms_control'
        $port = 8090
        $label = 'control'
        $cmd = 'control'
    } else {
        $label = $Country.ToLowerInvariant()
        $schema = "site_$label"
        $role = "hms_$label"
        $keyFile = "$local/site-$label.key"
        $row = psql @db -Atc "SELECT coalesce(db_schema::text,'pending') FROM control.platforms WHERE country='$Country'"
        if ($LASTEXITCODE -or !$row) {throw 'Create this platform in Super Admin first.'}
        if ($row -eq 'pending') {
            Backup-HotelDatabase
            $env:HMS_APP_PASSWORD = Initialize-LocalKey $keyFile
            psql @db -q -1 -v "app_schema=$schema" -v "app_role=$role" -v "site_code=$Country" -f db/local-platform.sql
            if ($LASTEXITCODE) {throw 'Platform setup rolled back.'}
        } elseif ($Country -eq 'SO') {
            $keyFile = "$local/somalia-db.key"
        } elseif ($Country -eq 'ET') {
            $role = 'hms_app'
        } elseif ($row -ne $schema) {throw 'Unexpected schema mapping.'}
        $settings = psql @db -Atc "SELECT api_port,web_port,currency,timezone FROM control.platforms WHERE country='$Country'"
        if ($LASTEXITCODE -or !$settings) {throw 'Missing platform settings.'}
        $port,$web,$env:HMS_CURRENCY,$env:HMS_TIMEZONE = $settings.Split('|')
        $env:HMS_COUNTRY = $Country
        $cmd = 'api'
    }
} finally {
    $env:PGPASSWORD = $null
    $env:HMS_CONTROL_INITIAL = $null
    $env:HMS_CONTROL_KEY = $null
    $env:HMS_APP_PASSWORD = $null
}
if (!(Test-SitePort $port)) {
    $exe = "$local\hotelhub-$label.exe"
    if ($Country -eq 'ET') { $exe = "$local\hotelhub-local.exe" }
    Push-Location backend
    try {
        go build -o $exe "./cmd/$cmd"
        if ($LASTEXITCODE) {throw 'Server build failed.'}
        $secret = if ($Country -eq 'ET') {$localSettings.HMS_APP_PASSWORD} else {(Get-Content -LiteralPath $keyFile -Raw).Trim()}
        $dsn = "postgres://$role" + ':' + [uri]::EscapeDataString($secret) + '@127.0.0.1:55432/hms?sslmode=disable'
        if ($Control) { $env:HMS_CONTROL_URL=$dsn; $env:HMS_CONTROL_PORT='8090' }
        else { $env:DATABASE_URL=$dsn; $env:HTTP_ADDR="127.0.0.1:$port" }
        $proc = Start-Process -FilePath $exe -WindowStyle Hidden -PassThru -RedirectStandardError "$local/$label-server.log"
        Set-Content -LiteralPath "$local/$label-api.pid" -Value $proc.Id
    } finally {
        $env:DATABASE_URL=$null
        $env:HMS_CONTROL_URL=$null
        Pop-Location
    }
    for ($i=0; $i -lt 50 -and !(Test-SitePort $port); $i++) { Start-Sleep -Milliseconds 200 }
    if ($proc.HasExited) {throw "Check .local/$label-server.log"}
}
if ($Control) {
    $page = Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:8090/'
    if ($page.Content -notmatch 'Sign in to Super Admin') {throw 'Port 8090 is in use.'}
    Write-Output 'Super Admin is ready at http://127.0.0.1:8090'
    exit 0
}
$env:HMS_API_TARGET = "http://127.0.0.1:$port"
if ((Invoke-RestMethod "$env:HMS_API_TARGET/api/health").status -ne 'ok') {throw 'Local API is unavailable.'}
if (!(Test-SitePort $web)) {
    $node = (Get-Command node.exe).Source
    $proc = Start-Process -FilePath $node -WorkingDirectory "$projectRoot/frontend" -WindowStyle Hidden -PassThru -ArgumentList 'node_modules/vite/bin/vite.js','--port',$web,'--strictPort' -RedirectStandardOutput "$local/$label-ui.log" -RedirectStandardError "$local/$label-ui-error.log"
    Set-Content -LiteralPath "$local/$label-ui.pid" -Value $proc.Id
    for ($i=0; $i -lt 60 -and !(Test-SitePort $web); $i++) { Start-Sleep -Milliseconds 200 }
}
if ((Invoke-RestMethod "http://127.0.0.1:$web/api/health").status -ne 'ok') {throw 'Local site is unavailable.'}
Write-Output "Platform ready at http://127.0.0.1:$web/platform"
