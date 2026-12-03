$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
& (Join-Path $PSScriptRoot 'scripts/start-duty-status.ps1')
docker compose --env-file .private/deployment.env -f compose.yml up -d
if ($LASTEXITCODE -ne 0) { throw 'WeKnora 启动失败' }
& (Join-Path $PSScriptRoot 'scripts/start-reader.ps1')
Start-Process 'http://127.0.0.1:18181'
