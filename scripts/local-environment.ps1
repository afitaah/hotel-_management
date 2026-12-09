$projectRoot = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $projectRoot '.env'

if (!(Test-Path -LiteralPath $envFile)) {
    $values = 'POSTGRES_PASSWORD', 'HMS_APP_PASSWORD', 'HMS_DEMO_PASSWORD' | ForEach-Object {
        "$_=$([guid]::NewGuid().ToString('N'))"
    }
    Set-Content -LiteralPath $envFile -Value $values -Encoding ascii
}

$localSettings = @{}
Get-Content -LiteralPath $envFile | ForEach-Object {
    if ($_ -match '^\s*(POSTGRES_PASSWORD|HMS_APP_PASSWORD|HMS_DEMO_PASSWORD)\s*=\s*(\S+)\s*$') {
        $localSettings[$Matches[1]] = $Matches[2]
    }
}
foreach ($key in 'POSTGRES_PASSWORD', 'HMS_APP_PASSWORD', 'HMS_DEMO_PASSWORD') {
    if (!$localSettings[$key]) { throw "Set $key in .env." }
}
