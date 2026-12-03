$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$taskRuntime = 'C:/Users/yuan/.codex/visualizations/2026/10/07/01a1149a-f527-7872-ad78-de2eca92e57e/new-plaza-reader-runtime'
New-Item -ItemType Directory -Path $taskRuntime -Force | Out-Null
$taskStatus = Join-Path $taskRoot 'plaza-data/reader-worker-status.json'
if (Test-Path -LiteralPath $taskStatus) {
    try {
        $taskBeat = Get-Content -LiteralPath $taskStatus -Raw | ConvertFrom-Json
        if ([DateTimeOffset]::UtcNow - [DateTimeOffset]::Parse($taskBeat.lastSeen) -lt [TimeSpan]::FromSeconds(25)) {
            Write-Output 'Reading assistant already connected'
            return
        }
    } catch { }
}
$taskPython = (Get-Command python).Source
Start-Process -FilePath $taskPython -ArgumentList @('-u', 'features/reader_worker.py') -WorkingDirectory $taskRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $taskRuntime 'worker-out.log') -RedirectStandardError (Join-Path $taskRuntime 'worker-error.log') | Out-Null
Write-Output 'Reading assistant started'
