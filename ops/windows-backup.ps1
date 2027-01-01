param(
    [ValidateSet('Run','ConfigureLive','Verify','ExportKey')][string]$Action='Run',
    [ValidateSet('Local','Railway','Both')][string]$Source='Both',
    [string]$Vault='D:\HotelHub-Backups',
    [string]$RecoveryPath,
    [switch]$Scheduled,
    [switch]$TestLocalRestore,
    [switch]$TestRailwayRestore,
    [ValidatePattern('^[0-9]{8}-[0-9]{6}$')][string]$StaffAuditStamp,
    [string]$DrillBin
)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$private=Join-Path $env:LOCALAPPDATA 'HotelHubBackup'
$gpg='C:\Program Files\Git\usr\bin\gpg.exe'
$keyFile=Join-Path $private 'archive-key.dpapi'
$liveFile=Join-Path $private 'railway-password.dpapi'
$ca=Join-Path $root '.local\railway-root.crt'
$stamp=Get-Date -Format 'yyyyMMdd-HHmmss'
if ($TestLocalRestore -and ($Action -ne 'Verify' -or $Source -ne 'Local')) {
    throw 'Restore drill requires -Action Verify -Source Local'
}
if ($TestRailwayRestore -and ($Action -ne 'Verify' -or $Source -ne 'Railway')) {
    throw 'Railway drill requires -Action Verify -Source Railway'
}

if (($StaffAuditStamp -or $DrillBin) -and !($TestRailwayRestore -and $Action -eq 'Verify' -and $Source -eq 'Railway')) {
    throw 'Staff audit requires a Railway restore drill'
}

function Test-IsolatedRailwayRestore($bin,$work,$check) {
    Get-ChildItem Env: | Where-Object Name -like 'PG*' | ForEach-Object {Remove-Item -LiteralPath "Env:\$($_.Name)"}
    $clock=[Diagnostics.Stopwatch]::StartNew()
    $data=Join-Path $work.FullName 'data'
    $env:PGHOST='127.0.0.1'
    $listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
    $listener.Start()
    $env:PGPORT=[string]$listener.LocalEndpoint.Port
    $listener.Stop()
    $env:PGUSER='hotelhub_drill'
    $env:PGPASSWORD=[guid]::NewGuid().ToString('N')
    $env:PGDATABASE='postgres'
    $env:PGSSLMODE='disable'
    $pw=Join-Path $work.FullName 'pw'
    Set-Content -LiteralPath $pw -Value $env:PGPASSWORD -Encoding ASCII
    & "$bin\initdb.exe" -D $data -U $env:PGUSER --encoding=UTF8 --auth=scram-sha-256 --pwfile=$pw | Out-Null
    if ($LASTEXITCODE) {throw 'Temporary init failed'}
    $arguments='start -D "{0}" -w -l "{0}\drill.log" -o "-h 127.0.0.1 -p {1}"' -f $data,$env:PGPORT
    $controller=Start-Process -FilePath "$bin\pg_ctl.exe" -ArgumentList $arguments -WindowStyle Hidden -PassThru
    $controller.WaitForExit()
    if ($controller.ExitCode) {throw 'Temporary server failed'}
    try {
        & "$bin\psql.exe" -w -X -q -v ON_ERROR_STOP=1 -f "$check\roles.sql" | Out-Null
        if ($LASTEXITCODE) {throw 'Role restore failed'}
        & "$bin\createdb.exe" -w -T template0 hotelhub_test
        if ($LASTEXITCODE) {throw 'Temporary database failed'}
        & "$bin\pg_restore.exe" -w -d hotelhub_test --single-transaction --exit-on-error "$check\database.dump"
        if ($LASTEXITCODE) {throw 'Database restore failed'}
        & "$bin\psql.exe" -w -X -d hotelhub_test -v ON_ERROR_STOP=1 -c "SELECT count(*) AS restored_tables FROM pg_tables WHERE schemaname IN ('site_et','site_so','control'); SELECT count(*) AS restored_hotels FROM site_et.hotels;"
        if ($LASTEXITCODE) {throw 'Table checks failed'}
        Write-Host "Restore and table checks took $($clock.Elapsed.TotalSeconds) seconds"
        if ($StaffAuditStamp) {
            $env:HMS_DRILL_OUTPUT=Join-Path $work.FullName 'staff-baseline.json'
            Push-Location (Join-Path $root 'backend')
            try {
                go test -count=1 -v -run '^TestStaffRestoreAudit$' ./internal/server
                if ($LASTEXITCODE -or !(Test-Path -LiteralPath $env:HMS_DRILL_OUTPUT)) {throw 'Staff audit failed'}
                $output=Join-Path $Vault "access-$StaffAuditStamp-$stamp.json.gpg"
                Invoke-BackupCrypt $env:HMS_DRILL_OUTPUT $output
                $copy=Join-Path $work.FullName 'verify.json'
                Invoke-BackupCrypt $output $copy -Decrypt
                if ((Get-FileHash $copy).Hash -ne (Get-FileHash $env:HMS_DRILL_OUTPUT).Hash) {throw 'Audit verification failed'}
                Write-Host "Encrypted baseline verified: $output"
            } finally {
                Remove-Item Env:HMS_DRILL_OUTPUT
                Pop-Location
            }
        }
    } finally {
        & "$bin\pg_ctl.exe" stop -D $data -m fast -w | Out-Null
        if ($LASTEXITCODE) {throw 'Cannot stop temporary server'}
    }
}

function Initialize-RestrictedDirectory([string]$Directory) {
    if (!(Test-Path -LiteralPath $Directory)) {
        $null=New-Item -ItemType Directory -Path $Directory
        $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
        icacls.exe $Directory /inheritance:r /grant:r "*${sid}:(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' | Out-Null
        if ($LASTEXITCODE) {throw 'Cannot protect backup directory'}
    }
}

function Read-ProtectedValue([string]$Path) {
    $secret=Get-Content -LiteralPath $Path -Raw | ConvertTo-SecureString
    return [Net.NetworkCredential]::new('', $secret).Password
}

function Invoke-BackupCrypt([string]$InputFile,[string]$OutputFile,[switch]$Decrypt) {
    $mode=@('--symmetric','--cipher-algo','AES256','--compress-algo','none')
    if ($Decrypt) {$mode=@('--decrypt')}
    Read-ProtectedValue $keyFile | & $gpg --batch --quiet --no-symkey-cache --pinentry-mode loopback --passphrase-fd 0 --output $OutputFile @mode -- $InputFile
    if ($LASTEXITCODE) {throw 'Archive encryption or decryption failed'}
}

# Store the Railway TCP proxy host and port in .local/railway-backup.json.
function Get-RailwayBackupEndpoint {
    $endpoint=Get-Content -Raw -LiteralPath (Join-Path $root '.local\railway-backup.json') | ConvertFrom-Json
    if ($endpoint.host -notmatch '^[a-z0-9.-]+$' -or $endpoint.port -notmatch '^\d{1,5}$' -or [int]$endpoint.port -lt 1 -or [int]$endpoint.port -gt 65535) {
        throw 'Invalid Railway backup host or port'
    }
    return $endpoint
}
function Set-BackupConnection([string]$Name) {
    Get-ChildItem Env: | Where-Object Name -like 'PG*' | ForEach-Object {Remove-Item -LiteralPath "Env:\$($_.Name)"}
    $env:PGCONNECT_TIMEOUT='15'
    $env:PGAPPNAME='HotelHub daily backup'
    $env:PGOPTIONS='-c default_transaction_read_only=on'
    if ($Name -eq 'Local') {
        $env:PGHOST='127.0.0.1'
        $env:PGPORT='55432'
        $env:PGUSER='hms_owner'
        $env:PGDATABASE='hms'
        $env:PGSSLMODE='disable'
        $line=Get-Content -LiteralPath (Join-Path $root '.env') | Where-Object {$_ -like 'POSTGRES_PASSWORD=*'}
        if (!$line) {throw 'Missing local database configuration'}
        $env:PGPASSWORD=($line -split '=',2)[1]
    } else {
        $endpoint=Get-RailwayBackupEndpoint
        $env:PGHOST=$endpoint.host
        $env:PGPORT=$endpoint.port
        $env:PGDATABASE='railway'
        $env:PGUSER='postgres'
        $env:PGSSLMODE='verify-full'
        $env:PGSSLROOTCERT=$ca
        if ($Action -eq 'ConfigureLive' -and $password) {
            $env:PGPASSWORD=[Net.NetworkCredential]::new('', $password).Password
        } else {
            $env:PGPASSWORD=Read-ProtectedValue $liveFile
        }
    }
}

function Invoke-DatabaseBackup([string]$Name) {
    $dir=Join-Path $Vault $Name
    $bin='C:\Program Files\PostgreSQL\17\bin'
    if ($Name -eq 'Railway') {$bin=Join-Path $root '.local\pg18\pgsql\bin'}
    if ($DrillBin) {$bin=$DrillBin}
    $null=New-Item -ItemType Directory -Path $dir -Force
    $work=New-Item -ItemType Directory -Path (Join-Path $private ([guid]::NewGuid().ToString()))
    $dump=Join-Path $work.FullName 'database.dump'
    $roles=Join-Path $work.FullName 'roles.sql'
    $archive=Join-Path $work.FullName 'backup.zip'
    $pending=Join-Path $dir "$stamp.zip.gpg.partial"
    try {
        if ($Action -eq 'Verify') {
            $latest=Get-ChildItem -LiteralPath $dir -Filter '*.zip.gpg' | Sort-Object Name -Descending | Select-Object -First 1
            if ($StaffAuditStamp) {$latest=Get-Item -LiteralPath (Join-Path $dir "$StaffAuditStamp.zip.gpg")}
            if (!$latest) {throw 'No archive found'}
            Invoke-BackupCrypt $latest.FullName $archive -Decrypt
        } else {
            Set-BackupConnection $Name
            & "$bin\pg_dump.exe" -w -Fc --lock-wait-timeout=30s --file=$dump --dbname=$env:PGDATABASE
            if ($LASTEXITCODE) {throw 'Database dump failed'}
            & "$bin\pg_dumpall.exe" -w --roles-only --no-role-passwords --file=$roles
            if ($LASTEXITCODE) {throw 'Role export failed'}
            $env:PGPASSWORD=$null
            Compress-Archive -LiteralPath $dump,$roles -DestinationPath $archive -CompressionLevel NoCompression
            Invoke-BackupCrypt $archive $pending
            $archive=Join-Path $work.FullName 'check.zip'
            Invoke-BackupCrypt $pending $archive -Decrypt
        }
        $check=Join-Path $work.FullName 'check'
        Expand-Archive -LiteralPath $archive -DestinationPath $check
        if (!(Test-Path -LiteralPath "$check\roles.sql")) {throw 'Missing roles'}
        & "$bin\pg_restore.exe" --exit-on-error --file=NUL "$check\database.dump"
        if ($LASTEXITCODE) {throw 'Archive validation failed'}
        if ($TestRailwayRestore) {Test-IsolatedRailwayRestore $bin $work $check}
        if ($TestLocalRestore) {
            Set-BackupConnection Local
            $env:PGOPTIONS=$null
            $target='hms_check_'+[guid]::NewGuid().ToString('N')
            & "$bin\createdb.exe" -w -T template0 $target
            if ($LASTEXITCODE) {throw 'Could not create verification database'}
            try {
                & "$bin\pg_restore.exe" -w --exit-on-error --single-transaction --dbname=$target "$check\database.dump"
                if ($LASTEXITCODE) {throw 'Local restore failed'}
                & "$bin\psql.exe" -w -X -d $target -v ON_ERROR_STOP=1 -c 'SELECT count(*) AS restored_hotels FROM public.hotels; SELECT count(*) AS restored_tables FROM pg_tables WHERE schemaname IN (''public'',''somalia'',''control'');'
                if ($LASTEXITCODE) {throw 'Restored schema check failed'}
            } finally {
                & "$bin\dropdb.exe" -w $target
                if ($LASTEXITCODE) {throw 'Could not remove the disposable database'}
            }
        }
        if ($Action -ne 'Verify') {
            [IO.File]::Move($pending,(Join-Path $dir "$stamp.zip.gpg"))
        }
    } finally {
        $env:PGPASSWORD=$null
        if ($work.Parent.FullName -eq (Resolve-Path -LiteralPath $private).Path -and $work.Name -match '^[0-9a-f-]{36}$' -and !(Test-Path -LiteralPath "$($work.FullName)\data\postmaster.pid")) {
            Remove-Item -LiteralPath $work.FullName -Recurse -Force
        }
    }
}

Initialize-RestrictedDirectory $private
Initialize-RestrictedDirectory $Vault
if ($Action -eq 'ConfigureLive') {
    $Host.UI.RawUI.WindowTitle='HotelHub - Railway daily backup setup'
    $endpoint=Get-RailwayBackupEndpoint
    Write-Host "HotelHub LIVE - $($endpoint.host):$($endpoint.port) / railway"
    Write-Host 'Railway > Postgres > Variables > POSTGRES_PASSWORD. Paste the actual value only.'
    Write-Host 'Windows will encrypt the password for your user account. Never send it in chat.'
    for ($attempt=0; $attempt -lt 3; $attempt++) {
        Add-Type -AssemblyName System.Windows.Forms
        $form=New-Object Windows.Forms.Form
        $form.Text='HotelHub - Railway Postgres'
        $form.StartPosition='CenterScreen'
        $form.TopMost=$true
        $form.ClientSize=New-Object Drawing.Size(510,180)
        $info=New-Object Windows.Forms.Label
        $info.SetBounds(18,18,475,54)
        $info.Text="Railway > Postgres > Variables > POSTGRES_PASSWORD`r`nPaste the actual password for postgres. No URL or variable name.`r`nWindows will protect it for this user after verification."
        $box=New-Object Windows.Forms.TextBox
        $box.SetBounds(18,78,470,28)
        $box.UseSystemPasswordChar=$true
        $submit=New-Object Windows.Forms.Button
        $submit.Text='Verify and save'
        $submit.SetBounds(345,123,143,36)
        $submit.DialogResult='OK'
        $form.AcceptButton=$submit
        $form.Controls.AddRange(@($info,$box,$submit))
        if ($form.ShowDialog() -ne 'OK' -or !$box.Text.Length) {$form.Dispose();exit 1}
        $password=$box.Text | ConvertTo-SecureString -AsPlainText -Force
        $box.Clear()
        $form.Dispose()
        Set-BackupConnection Railway
        $ok=$null
        if ($env:PGPASSWORD -match '^\$\{\{|^postgres(ql)?://|^(PGPASSWORD|POSTGRES_PASSWORD)=') {
            $status='Paste only the resolved POSTGRES_PASSWORD value, not a reference or URL.'
        } else {
            $ErrorActionPreference='Continue'
            $response=& "$root\.local\pg18\pgsql\bin\psql.exe" -X -w -qAt -c "SELECT current_database()='railway' AND current_user='postgres' AND to_regclass('site_et.hotels') IS NOT NULL" 2>&1
            $ErrorActionPreference='Stop'
            if ($LASTEXITCODE -eq 0 -and "$response" -eq 't') {$ok='t';$status='Login verified'}
            elseif ("$response" -match 'password authentication failed') {$status='Railway rejected the database password. Use POSTGRES_PASSWORD on the Postgres service.'}
            elseif ("$response" -match 'certificate|SSL') {$status='Railway TLS validation failed.'}
            elseif ($LASTEXITCODE -eq 0) {$status='Wrong database or missing HotelHub schema.'}
            else {$status='Could not reach PostgreSQL. Check the network and proxy.'}
        }
        $env:PGPASSWORD=$null
        "$stamp ConfigureLive $status" | Tee-Object -FilePath (Join-Path $Vault 'backup.log') -Append
        if ($ok -eq 't') {break}
        [void][Windows.Forms.MessageBox]::Show($status,'HotelHub')
    }
    if ($ok -ne 't') {throw 'Connection failed. Nothing saved.'}
    $password | ConvertFrom-SecureString | Set-Content -NoNewline -Encoding ASCII -LiteralPath $liveFile
    $password=$null
    Write-Host 'Verified. Your encrypted password has been saved. Starting the first backup.'
    $Source='Railway'
}
if (!(Test-Path -LiteralPath $keyFile)) {
    if ($Action -in @('Verify','ExportKey') -or (Get-ChildItem -LiteralPath $Vault -Recurse -Filter '*.zip.gpg')) {
        throw 'Missing archive key. Use your offline recovery copy.'
    }
    $bytes=New-Object byte[] 48
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    [Convert]::ToBase64String($bytes) | ConvertTo-SecureString -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -NoNewline -Encoding ASCII -LiteralPath $keyFile
}
if ($Action -eq 'ExportKey') {
    if (!$RecoveryPath -or (Test-Path -LiteralPath $RecoveryPath)) {throw 'Choose a new file on a secure offline drive'}
    Read-ProtectedValue $keyFile | Set-Content -NoNewline -Encoding ASCII -LiteralPath $RecoveryPath
    exit 0
}
$failed=$false
foreach ($name in @('Local','Railway')) {
    if ($Source -ne 'Both' -and $Source -ne $name) {continue}
    if ($Scheduled -and $Action -eq 'Run') {
        $cutoff=(Get-Date).Date.AddHours(19)
        if ((Get-Date) -lt $cutoff) {$cutoff=$cutoff.AddDays(-1)}
        $saved=Get-ChildItem -LiteralPath (Join-Path $Vault $name) -Filter '*.zip.gpg' -ErrorAction SilentlyContinue |
            Where-Object LastWriteTime -ge $cutoff | Select-Object -First 1
        if ($saved) {continue}
    }
    try {
        if ($name -eq 'Railway' -and !(Test-Path -LiteralPath $liveFile) -and $Action -ne 'Verify') {
            $message='Railway not configured'
            $failed=$true
        } else {
            Invoke-DatabaseBackup $name
            $message="$name verified"
        }
    } catch {
        $failed=$true
        $message="$name failed at script line $($_.InvocationInfo.ScriptLineNumber)"
    }
    "$stamp $Action $message" | Tee-Object -FilePath (Join-Path $Vault 'backup.log') -Append
}
if ($failed) {exit 1}
