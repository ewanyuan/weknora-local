$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$taskRuntime = Join-Path $taskRoot 'duty-state'
New-Item -ItemType Directory -Path $taskRuntime -Force | Out-Null
$taskBridge = Join-Path $taskRoot 'features/duty_status_bridge.py'
$taskOutput = Join-Path $taskRuntime 'native-status.json'
if (-not (Test-Path -LiteralPath $taskBridge)) { throw 'Duty status bridge is missing' }
$taskPython = (Get-Command python).Source
$taskExisting = Get-CimInstance Win32_Process -Filter "Name = 'python.exe'" | Where-Object {
    $_.CommandLine -and $_.CommandLine.Contains($taskBridge) -and $_.CommandLine.Contains($taskOutput) -and $_.CommandLine.Contains('--interval')
}
if ($taskExisting) {
    Write-Output 'Opportunity status connection is already running'
    return
}
$taskArguments = @('-u', ('"' + $taskBridge + '"'), '--output', ('"' + $taskOutput + '"'), '--interval', '30')
$taskProcess = Start-Process -FilePath $taskPython -ArgumentList $taskArguments -WorkingDirectory $taskRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $taskRuntime 'bridge-out.log') -RedirectStandardError (Join-Path $taskRuntime 'bridge-error.log') -PassThru
Set-Content -LiteralPath (Join-Path $taskRuntime 'bridge.pid') -Value $taskProcess.Id -Encoding Ascii
Write-Output 'Opportunity status connection started'
