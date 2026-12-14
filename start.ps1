$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$runtime = Join-Path $PSScriptRoot '..\..\runtime'
$php = Join-Path $runtime 'php\php.exe'
if (!(Test-Path $php)) { $php = (Get-Command php).Source }
$ctl = Join-Path $runtime 'node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe'
$data = Join-Path $runtime 'data'
if ((Test-Path $ctl) -and (Test-Path .env) -and (Select-String -Quiet -Path .env -Pattern '^DB_HOST=127\.0\.0\.1$')) {
    & $ctl -D $data status
    if ($LASTEXITCODE -ne 0) {
        & $ctl -D $data -l "$runtime\pg.log" -o '-p 55432 -h 127.0.0.1' start
        if ($LASTEXITCODE -ne 0) { throw 'Could not start local PostgreSQL.' }
    }
}
if (!(Test-Path web\dist\index.html)) {
    npm.cmd --prefix web ci
    if ($LASTEXITCODE -ne 0) { throw 'Web dependency installation failed.' }
    npm.cmd --prefix web run build
    if ($LASTEXITCODE -ne 0) { throw 'Web build failed.' }
}
& $php bin/sync create-schema
if ($LASTEXITCODE -ne 0) { throw 'Database setup failed.' }
& $php -d display_errors=0 -d upload_max_filesize=128M -d post_max_size=130M -d max_execution_time=300 -S 127.0.0.1:8090 -t web/dist public/index.php
