[CmdletBinding()]
param(
    [switch]$Clean
)

$ErrorActionPreference = "Stop"
$pluginRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$manifest = Get-Content -Raw -LiteralPath (Join-Path $pluginRoot ".codex-plugin\plugin.json") | ConvertFrom-Json
$bundleManifestPath = Join-Path $pluginRoot "dsh-plugin\package.json"
$bundleManifest = Get-Content -Raw -LiteralPath $bundleManifestPath | ConvertFrom-Json
$distRoot = Join-Path $pluginRoot "dist"
$stageRoot = Join-Path $distRoot $manifest.name
$archivePath = Join-Path $distRoot "APISwitch-DeepSeek-Harness-v$($manifest.version).zip"

if ($manifest.version -ne $bundleManifest.version) {
    throw "Version mismatch: .codex-plugin/plugin.json is $($manifest.version) but dsh-plugin/package.json is $($bundleManifest.version)."
}
if (-not (Test-Path -LiteralPath (Join-Path $pluginRoot "dsh-plugin\lib\index.js"))) {
    throw "dsh-plugin/lib/index.js is missing; the native bundle is not complete."
}
if ($Clean -and (Test-Path -LiteralPath $stageRoot)) {
    Remove-Item -LiteralPath $stageRoot -Recurse -Force
}
if (Test-Path -LiteralPath $archivePath) { Remove-Item -LiteralPath $archivePath -Force }
New-Item -ItemType Directory -Force -Path $stageRoot | Out-Null

# The DSH bundle is the deliverable: host half, browser panel, locales, icon.
Copy-Item -LiteralPath (Join-Path $pluginRoot "dsh-plugin") -Destination $stageRoot -Recurse -Force
# Never ship installed dependencies, packed tarballs or scratch files.
Get-ChildItem -LiteralPath (Join-Path $stageRoot "dsh-plugin") -Recurse -Directory -Filter "node_modules" -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force
Get-ChildItem -LiteralPath (Join-Path $stageRoot "dsh-plugin") -Recurse -File |
    Where-Object { $_.Extension -eq ".tgz" -or $_.Name -like "tmp-*" } |
    Remove-Item -Force

foreach ($directory in @(".codex-plugin", "skills")) {
    Copy-Item -LiteralPath (Join-Path $pluginRoot $directory) -Destination $stageRoot -Recurse -Force
}
Copy-Item -LiteralPath (Join-Path $pluginRoot "README.md") -Destination $stageRoot -Force
$docsRoot = Join-Path $pluginRoot "docs"
if (Test-Path -LiteralPath $docsRoot) {
    New-Item -ItemType Directory -Force -Path (Join-Path $stageRoot "docs") | Out-Null
    Copy-Item -LiteralPath (Join-Path $docsRoot "native-adapter-spec.md") -Destination (Join-Path $stageRoot "docs") -Force
}

$stagedFiles = @(Get-ChildItem -LiteralPath $stageRoot -Recurse -File)
if ($stagedFiles.Count -eq 0) {
    throw "Nothing was staged into $stageRoot; refusing to write an empty archive."
}
Compress-Archive -LiteralPath $stageRoot -DestinationPath $archivePath -CompressionLevel Optimal
[pscustomobject]@{
    archive = $archivePath
    version = $manifest.version
    files = $stagedFiles.Count
    size = (Get-Item -LiteralPath $archivePath).Length
} | ConvertTo-Json
