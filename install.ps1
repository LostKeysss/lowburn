$ErrorActionPreference = "Stop"
$src = Join-Path $PSScriptRoot "lowburn.js"
if (!(Test-Path $src)) { Write-Error "lowburn.js not found beside install.ps1"; exit 1 }
$cfgDir = (spicetify config-dir).Trim()
$extDir = Join-Path $cfgDir "Extensions"
New-Item -ItemType Directory -Force -Path $extDir | Out-Null
Copy-Item -Path $src -Destination (Join-Path $extDir "lowburn.js") -Force
spicetify config extensions lowburn.js
spicetify apply
Write-Host "Lowburn installed and applied." -ForegroundColor Green
