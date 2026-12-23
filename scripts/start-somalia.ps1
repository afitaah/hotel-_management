# Local development only. The Ethiopian site can stay running throughout.
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/local-environment.ps1"
Set-Location -LiteralPath $projectRoot
$local = Join-Path $projectRoot '.local'
$keyFile = Join-Path $local 'somalia-db.key'
if (!(Test-Path -LiteralPath "$local/postgres/PG_VERSION")) { throw 'Set up the local hms database first.' }
pg_isready -q -h 127.0.0.1 -p 55432 -U hms_owner -d hms
if ($LASTEXITCODE) {
    pg_ctl start -D "$local/postgres" -l "$local/postgres.log" -o '-h 127.0.0.1 -p 55432' -w
    if ($LASTEXITCODE) { throw 'Local PostgreSQL failed to start.' }
}
$dbArgs = '-X','-w','-h','127.0.0.1','-p','55432','-U','hms_owner','-d','hms','-v','ON_ERROR_STOP=1'
$env:PGPASSWORD = $localSettings.POSTGRES_PASSWORD
try {
    $exists = psql @dbArgs -Atc "SELECT to_regnamespace('somalia') IS NOT NULL"
    if ($LASTEXITCODE) { throw 'Cannot check the local database.' }
    if ($exists -eq 'f') {
        $backup = Join-Path $local "before-somalia-$(Get-Date -Format yyyyMMdd-HHmmss).dump"
        pg_dump -w -h 127.0.0.1 -p 55432 -U hms_owner -d hms -Fc -f $backup
        if ($LASTEXITCODE) { throw 'Backup failed.' }
        pg_restore -l $backup | Out-Null
        if ($LASTEXITCODE) { throw 'Backup archive check failed.' }
        if (!(Test-Path -LiteralPath $keyFile)) {
            Set-Content -LiteralPath $keyFile -Value ([guid]::NewGuid().ToString('N')) -Encoding ascii -NoNewline
        }
        $env:HMS_APP_PASSWORD = (Get-Content -LiteralPath $keyFile -Raw).Trim()
        $env:HMS_DEMO_PASSWORD = $localSettings.HMS_DEMO_PASSWORD
        psql @dbArgs -q --single-transaction -f db/local-somalia.sql
        if ($LASTEXITCODE) { throw 'Somalia setup failed. PostgreSQL rolled back the transaction.' }
    }
} finally {
    $env:PGPASSWORD = $null
    $env:HMS_APP_PASSWORD = $null
    $env:HMS_DEMO_PASSWORD = $null
}

function Test-LocalListener([int]$Port) {
    $client = [System.Net.Sockets.TcpClient]::new()
    try { $client.Connect('127.0.0.1',$Port); return $true }
    catch { return $false }
    finally { $client.Dispose() }
}
$apiUrl = 'http://127.0.0.1:8081'
$webUrl = 'http://127.0.0.1:5174'
if (!(Test-LocalListener 8081)) {
    $exe = Join-Path $local 'hotelhub-so.exe'
    Push-Location backend
    try {
        go build -o $exe ./cmd/api
        if ($LASTEXITCODE) { throw 'API build failed.' }
        $key = [uri]::EscapeDataString((Get-Content -LiteralPath $keyFile -Raw).Trim())
        $env:DATABASE_URL = "postgres://hms_so:$key@127.0.0.1:55432/hms?sslmode=disable"
        $env:HTTP_ADDR = '127.0.0.1:8081'
        $env:HMS_COUNTRY = 'SO'
        $env:HMS_CURRENCY = 'USD'
        $env:HMS_TIMEZONE = 'Africa/Mogadishu'
        $api = Start-Process -FilePath $exe -WindowStyle Hidden -PassThru -RedirectStandardError "$local/so-api.log"
        Set-Content -LiteralPath "$local/so-api.pid" -Value $api.Id
    } finally {
        $env:DATABASE_URL = $null
        Pop-Location
    }
    for ($i=0; $i -lt 60 -and !(Test-LocalListener 8081); $i++) { Start-Sleep -Milliseconds 200 }
}
$apiProcess = Get-Process -Id (Get-Content -LiteralPath "$local/so-api.pid")
if ($apiProcess.Path -ne "$local\hotelhub-so.exe" -or (Invoke-RestMethod "$apiUrl/api/health").status -ne 'ok') {
    throw 'Check port 8081 and .local/so-api.log.'
}
if (!(Test-LocalListener 5174)) {
    $env:HMS_API_TARGET = $apiUrl
    $node = (Get-Command node.exe).Source
    $web = Start-Process -FilePath $node -WorkingDirectory "$projectRoot/frontend" -WindowStyle Hidden -PassThru -ArgumentList 'node_modules/vite/bin/vite.js','--port','5174','--strictPort' -RedirectStandardOutput "$local/so-web.log" -RedirectStandardError "$local/so-web-error.log"
    Set-Content -LiteralPath "$local/so-web.pid" -Value $web.Id
    for ($i=0; $i -lt 60 -and !(Test-LocalListener 5174); $i++) { Start-Sleep -Milliseconds 200 }
}
if ((Invoke-RestMethod "$webUrl/api/health").status -ne 'ok') { throw 'Check the Somalia web server.' }
Write-Output "Somalia platform ready at $webUrl/platform"
