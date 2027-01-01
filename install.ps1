# Lowburn v1.4.1 installer / updater (Windows)
# Installs lowburn.js and retires the previous lowgpu-fullscreen.js extension
# by moving it out of the Extensions folder. Saved preferences stay in place
# and are migrated by the extension on next launch. Nothing is deleted.
[CmdletBinding()]
param(
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

$Name = 'lowburn.js'
$OldName = 'lowgpu-fullscreen.js'
$Source = Join-Path $PSScriptRoot $Name
if (-not (Test-Path -LiteralPath $Source)) {
    Write-Error "Missing $Name next to install.ps1"
    exit 1
}

$SpiceRoot = Join-Path $env:APPDATA 'spicetify'
$spicetifyCmd = Get-Command spicetify -ErrorAction SilentlyContinue
if ($spicetifyCmd) {
    try {
        $cfg = (& spicetify config-dir | Out-String).Trim()
        if ($cfg) { $SpiceRoot = $cfg }
    } catch { }
}
$ExtDir = Join-Path $SpiceRoot 'Extensions'
$RetiredDir = Join-Path $SpiceRoot 'Extensions-retired'
$Target = Join-Path $ExtDir $Name

function Move-Retired([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return }
    New-Item -ItemType Directory -Path $RetiredDir -Force | Out-Null
    $dest = Join-Path $RetiredDir (Split-Path $Path -Leaf)
    if (Test-Path -LiteralPath $dest) {
        $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
        $dest = Join-Path $RetiredDir ((Split-Path $Path -Leaf) + '.' + $stamp)
    }
    Move-Item -LiteralPath $Path -Destination $dest
    Write-Host "Moved orphaned $(Split-Path $Path -Leaf) out of Extensions to $dest"
}

if ($DryRun) {
    Write-Host "[DryRun] Would copy $Source -> $Target"
    Write-Host "[DryRun] Would move $OldName and leftover backups out of $ExtDir"
    Write-Host "[DryRun] Would disable $OldName and enable $Name"
    exit 0
}

New-Item -ItemType Directory -Path $ExtDir -Force | Out-Null

$candidates = @()
$candidates += Join-Path $ExtDir $OldName
if (Test-Path -LiteralPath $ExtDir) {
    $candidates += @(Get-ChildItem -LiteralPath $ExtDir -File -Filter "$OldName.bak-*" | ForEach-Object { $_.FullName })
    $candidates += @(Get-ChildItem -LiteralPath $ExtDir -File -Filter "$Name.bak-*" | ForEach-Object { $_.FullName })
}
foreach ($old in $candidates) { Move-Retired $old }

Copy-Item -LiteralPath $Source -Destination $Target -Force
Write-Host "Installed: $Target"

if ($spicetifyCmd) {
    & spicetify config extensions "$OldName-"
    & spicetify config extensions $Name
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    & spicetify apply
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Write-Host 'Lowburn enabled and applied. Previous extension disabled if it was listed.'
} else {
    Write-Warning 'Spicetify CLI not found on PATH. Enable manually with:'
    Write-Host "  spicetify config extensions $OldName-"
    Write-Host "  spicetify config extensions $Name"
    Write-Host '  spicetify apply'
}
