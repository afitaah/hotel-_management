$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/local-environment.ps1"

$localDir = Join-Path $projectRoot '.local'
$dataDir = Join-Path $localDir 'postgres'
$dbPort = '55432'
New-Item -ItemType Directory -Path $localDir -Force | Out-Null

if (!(Test-Path -LiteralPath (Join-Path $dataDir 'PG_VERSION'))) {
    $passwordFile = Join-Path $localDir "init-$([guid]::NewGuid().ToString('N')).tmp"
    try {
        Set-Content -LiteralPath $passwordFile -Value $localSettings.POSTGRES_PASSWORD -Encoding ascii
        initdb -D $dataDir -U hms_owner --auth=scram-sha-256 --encoding=UTF8 --pwfile=$passwordFile
        if ($LASTEXITCODE) { throw 'PostgreSQL initialization failed.' }
    } finally {
        if (Test-Path -LiteralPath $passwordFile) { Remove-Item -LiteralPath $passwordFile }
    }
}

pg_ctl status -D $dataDir *> $null
if ($LASTEXITCODE -ne 0) {
    pg_ctl start -D $dataDir -l (Join-Path $localDir 'postgres.log') -o "-h 127.0.0.1 -p $dbPort" -w
    if ($LASTEXITCODE) { throw 'PostgreSQL could not start. See .local/postgres.log.' }
}

$savedPassword = $env:PGPASSWORD
$savedAppPassword = $env:HMS_APP_PASSWORD
$savedDemoPassword = $env:HMS_DEMO_PASSWORD
try {
    $env:PGPASSWORD = $localSettings.POSTGRES_PASSWORD
    $env:HMS_APP_PASSWORD = $localSettings.HMS_APP_PASSWORD
    $env:HMS_DEMO_PASSWORD = $localSettings.HMS_DEMO_PASSWORD
    $connection = '-X', '-w', '-h', '127.0.0.1', '-p', $dbPort, '-U', 'hms_owner', '-v', 'ON_ERROR_STOP=1'
    $dbExists = psql @connection -d postgres -Atc "SELECT 1 FROM pg_database WHERE datname = 'hms'"
    if ($LASTEXITCODE) { throw 'Could not connect to the local PostgreSQL instance.' }
    if ($dbExists -ne '1') {
        psql @connection -d postgres -c 'CREATE DATABASE hms'
        if ($LASTEXITCODE) { throw 'Could not create the HotelHub database.' }
    }
    $schemaExists = psql @connection -d hms -Atc "SELECT to_regclass('public.tenants') IS NOT NULL"
    if ($LASTEXITCODE) { throw 'Could not check the local database schema.' }
    if ($schemaExists -eq 'f') {
        psql @connection -d hms --single-transaction -f (Join-Path $projectRoot 'db/01-schema.sql') -f (Join-Path $projectRoot 'db/02-demo.sql')
        if ($LASTEXITCODE) { throw 'Could not initialize the HotelHub schema and demo data.' }
    }
    Write-Output "HotelHub PostgreSQL is ready on 127.0.0.1:$dbPort."
} finally {
    $env:PGPASSWORD = $savedPassword
    $env:HMS_APP_PASSWORD = $savedAppPassword
    $env:HMS_DEMO_PASSWORD = $savedDemoPassword
}
