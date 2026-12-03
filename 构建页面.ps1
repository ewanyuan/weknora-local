$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath($PSScriptRoot)
$taskLocation = Get-Content -LiteralPath (Join-Path $taskRoot 'ui-location.json') -Raw | ConvertFrom-Json
$taskSource = [IO.Path]::GetFullPath($taskLocation.frontend_source_root)
$taskPublished = [IO.Path]::GetFullPath($taskLocation.frontend_dist_root)
foreach ($taskPath in @($taskSource, $taskPublished)) {
    if (-not $taskPath.StartsWith($taskRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw '页面目录不在新版项目内' }
}
if (-not (Test-Path -LiteralPath (Join-Path $taskSource 'node_modules'))) {
    if (-not (Test-Path -LiteralPath $taskLocation.dependency_cache_root)) { throw '开发依赖缓存缺失；请在 frontend-source 安装依赖。运行新版不受影响。' }
    New-Item -ItemType Junction -Path (Join-Path $taskSource 'node_modules') -Value $taskLocation.dependency_cache_root | Out-Null
}
Push-Location -LiteralPath $taskSource
try {
    $env:NODE_OPTIONS = '--max-old-space-size=3072 --max-semi-space-size=16'
    npm run build
    if ($LASTEXITCODE -ne 0) { throw '页面构建未完成，已发布页面保留' }
    Get-ChildItem -LiteralPath (Join-Path $taskSource 'dist') | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $taskPublished -Recurse -Force
    }
} finally { Pop-Location }
Write-Output '页面已更新，浏览器刷新后生效'
