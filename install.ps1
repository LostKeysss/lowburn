# SPDX-License-Identifier: MIT
# Lowburn v1.4.2 installer, updater and uninstaller (Windows)
# Usage: install.ps1 [-ConfigDir <absolute-path>] [-DryRun] | install.ps1 [-ConfigDir <absolute-path>] -Uninstall [-DryRun]
# Removes only known Lowburn files at known paths whose SHA-256 matches.
# Saved preferences and other extensions are never changed.
[CmdletBinding()]
param(
    [switch]$DryRun,
    [switch]$Uninstall,
    [AllowEmptyString()]
    [AllowNull()]
    [string]$ConfigDir
)

$ErrorActionPreference = 'Stop'

$NewHash = 'e4d96b6b3bff2bba23c921deb675d50bbee970a83b0b4db3ea6615e03f92a159'
$LicenseHash = '2e333fdbfeb92774b25eb7e3ac92a0b7ef640b1eb02834087a1620ea8734a8f2'
$KnownJs = @('e4d96b6b3bff2bba23c921deb675d50bbee970a83b0b4db3ea6615e03f92a159', '7ccacf98900dc0f45f23385bee9ad2c328b91b5cb7f96d18a46ccbb1f78597b1', '38912d146af8a7f0d88eb897d404c1e4c53ab9b924de82a3fa39cd72b8edc1d0', '4c77fd502d94d35da649595fffdb96cef52a1590fa3ba4ef3a460aa7eee8f4e3', '4fb509e58092874c89b14b4fc9816a90b307aa28a3104b539ebebbd5d4d4197e', '7bf3f2d82bfa914b15c94c309f50853d83c6bc94931b944c1f4a86f31271fd30', 'cbbc38822378658c492cc3473bc0adff2d4f48fe2f5ca4c56101914fd9897627', 'edb13d850ea1fc6e7776a42c92494d2ea14ff15bfa18b18dfb7b66a0624c5411', 'f1cf2ae08bc7e1495d4de4805171d75a97fa76d0120d3a8ad330765fca90709a', 'f837a2b1fc281f9546afd2a83812d0ea50662b71e39debd13d9609d5facf7dd2', 'fda5979dcb5c3a342b9929a17e86eb4032424d8ee3313f52a9d5aaba74fb9837')

$script:Mode = 'install'
if ($Uninstall) { $script:Mode = 'uninstall' }
$script:Lines = New-Object System.Collections.Generic.List[string]
$script:Cfg = ''
$script:Ini = ''
$script:Tx = ''
$script:Active = $false
$script:Completed = $false
$script:RolledBack = $false
$script:CfgTouched = $false
$script:JsTouched = $false
$script:LicTouched = $false
$script:HadJs = $false
$script:HadLic = $false
$script:HadIni = $false
$script:CreatedExt = $false
$script:LogOk = $false
$script:RemoveFailed = $false
$script:SpiceProc = $null
$script:RetainedPending = $false

function Log([string]$Message) { $script:Lines.Add($Message) }
function Fail([string]$Message) { throw [System.InvalidOperationException]::new("Lowburn: $Message") }

function Exists([string]$Path) {
    if (Test-SafeLink $Path) { return $true }
    return ([IO.File]::Exists($Path) -or [IO.Directory]::Exists($Path))
}

function Test-SafeLink([string]$Path) {
    try {
        $attr = [IO.File]::GetAttributes($Path)
        return (($attr -band [IO.FileAttributes]::ReparsePoint) -ne 0)
    } catch {
        try {
            $parent = [IO.Path]::GetDirectoryName($Path)
            $name = [IO.Path]::GetFileName($Path)
            if ($parent -and $name -and [IO.Directory]::Exists($parent)) {
                foreach ($entry in [IO.Directory]::GetFileSystemEntries($parent)) {
                    if ([IO.Path]::GetFileName($entry) -ceq $name -or
                        ([IO.Path]::DirectorySeparatorChar -eq '\' -and [IO.Path]::GetFileName($entry) -eq $name)) {
                        $item = Get-Item -LiteralPath $entry -Force
                        if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { return $true }
                    }
                }
            }
        } catch { }
        return $false
    }
}

function Safe([string]$Path) {
    if ([string]::IsNullOrWhiteSpace($Path)) { return $false }
    if (-not [IO.Path]::IsPathRooted($Path)) { return $false }
    foreach ($part in ($Path -split '[\\/]')) {
        if ($part -eq '..') { return $false }
    }
    $root = [IO.Path]::GetPathRoot($Path)
    if ([string]::IsNullOrEmpty($root)) { return $false }
    $windows = ([IO.Path]::DirectorySeparatorChar -eq '\')
    if ($windows) {
        if (-not ($Path -match '^[A-Za-z]:[\\/]' -or $Path -match '^\\\\')) { return $false }
    } elseif (-not $Path.StartsWith('/')) { return $false }

    $rest = $Path.Substring($root.Length)
    $cur = $root
    if (Test-SafeLink $cur) { return $false }
    foreach ($part in ($rest -split '[\\/]')) {
        if ([string]::IsNullOrEmpty($part) -or $part -eq '.') { continue }
        $cur = [IO.Path]::Combine($cur, $part)
        if (Test-SafeLink $cur) { return $false }
    }
    return $true
}

function P([string]$Rel) {
    $x = $Rel.Replace('/', [IO.Path]::DirectorySeparatorChar)
    return [IO.Path]::Combine($script:Cfg, $x)
}

function Plain([string]$Path) {
    return ((Safe $Path) -and [IO.File]::Exists($Path))
}

function Hash([string]$Path) {
    $sha = [Security.Cryptography.SHA256]::Create()
    $stream = $null
    try {
        $stream = [IO.File]::OpenRead($Path)
        $bytes = $sha.ComputeHash($stream)
        return (($bytes | ForEach-Object { $_.ToString('x2') }) -join '')
    } finally {
        if ($stream) { $stream.Dispose() }
        $sha.Dispose()
    }
}

function Matches([string]$Rel) {
    foreach ($part in ($Rel -split '[\\/]')) { if ($part -eq '..') { return $false } }
    $path = P $Rel
    if (-not (Plain $path)) { return $false }
    $h = Hash $path
    if ($Rel -ceq 'Extensions/lowburn.LICENSE.txt') { return ($h -ceq $LicenseHash) }
    $allowed = $false
    foreach ($pattern in @(
        '^Extensions/(lowburn|lowgpu-fullscreen)\.js$',
        '^Extensions/(lowburn|lowgpu-fullscreen)\.js\.bak-[0-9]{8}-[0-9]{6}$',
        '^Extensions-retired/(lowburn|lowgpu-fullscreen)\.js(\.bak-[0-9]{8}-[0-9]{6})?(\.[0-9]{8}-[0-9]{6})?$',
        '^Extensions-backups/pre-lowgpu-v[0-9]+\.[0-9]+\.[0-9]+-[0-9]{8}-[0-9]{6}/lowgpu-fullscreen\.js$',
        '^Extensions-removed/[0-9]{8}-[0-9]{6}/lowgpu-fullscreen\.js$'
    )) {
        if ($Rel -cmatch $pattern) { $allowed = $true; break }
    }
    if (-not $allowed) { return $false }
    foreach ($known in $KnownJs) { if ($h -ceq $known) { return $true } }
    return $false
}

function Clean-Name([string]$Rel) {
    return $Rel.Replace([string][char]10, '?').Replace([string][char]13, '?')
}

function Skip([string]$Rel, [string]$Reason) {
    if (-not (Safe (P $Rel))) { $Reason = 'unsafe path or symlink' }
    Log ("skipped " + (Clean-Name $Rel) + " ($Reason)")
}

function Children([string]$Rel) {
    $d = P $Rel
    if (-not (Safe $d) -or -not [IO.Directory]::Exists($d)) { return @() }
    $result = @()
    foreach ($entry in [IO.Directory]::GetFileSystemEntries($d)) {
        $result += ($Rel + '/' + [IO.Path]::GetFileName($entry))
    }
    return $result
}

function Registered([string]$Name) {
    if (-not (Plain $script:Ini)) { return $false }
    foreach ($line in [IO.File]::ReadAllLines($script:Ini)) {
        if ($line -match '^\s*extensions\s*=(.*)$') {
            foreach ($part in ($Matches[1] -split '[|,]')) {
                if ($part.Trim() -ceq $Name) { return $true }
            }
        }
    }
    return $false
}

function Get-CliTimeout([string]$Name, [int]$Default) {
    $value = [Environment]::GetEnvironmentVariable($Name)
    if ([string]::IsNullOrEmpty($value)) { return $Default }
    if ($value -cnotmatch '^[1-9][0-9]{0,3}$') { Fail 'CLI timeouts must be whole seconds from 1 to 9999' }
    return [int]$value
}

function Stop-Spice {
    $proc = $script:SpiceProc
    $script:SpiceProc = $null
    if ($null -eq $proc) { return }
    try {
        if (-not $proc.HasExited) {
            if ([IO.Path]::DirectorySeparatorChar -eq '\') {
                try {
                    $killer = New-Object System.Diagnostics.Process
                    $ki = New-Object System.Diagnostics.ProcessStartInfo
                    $ki.FileName = [IO.Path]::Combine([Environment]::SystemDirectory, 'taskkill.exe')
                    $ki.Arguments = '/PID ' + [string]$proc.Id + ' /T /F'
                    $ki.UseShellExecute = $false
                    $ki.CreateNoWindow = $true
                    $ki.RedirectStandardOutput = $true
                    $ki.RedirectStandardError = $true
                    $killer.StartInfo = $ki
                    [void]$killer.Start()
                    [void]$killer.StandardOutput.BaseStream.CopyToAsync([IO.Stream]::Null)
                    [void]$killer.StandardError.BaseStream.CopyToAsync([IO.Stream]::Null)
                    if (-not $killer.WaitForExit(5000)) { $killer.Kill() }
                    $killer.Dispose()
                } catch { }
            } else {
                try { $proc.Kill($true) } catch { }
            }
            if (-not $proc.HasExited) { $proc.Kill() }
            [void]$proc.WaitForExit(5000)
        }
    } catch { }
    try { $proc.Dispose() } catch { }
}

# Only these commands may be sent to Spicetify. Every CLI call is bound to the
# resolved directory, has no interactive input, and is stopped after a timeout.
function Run-Spice([string[]]$Arguments, [string]$Message) {
    $joined = $Arguments -join ' '
    $allowed = @('config extensions lowburn.js', 'config extensions lowburn.js-', 'config extensions lowgpu-fullscreen.js-', 'apply')
    if ($allowed -cnotcontains $joined) { Fail 'refused unsupported Spicetify command' }

    $limit = $script:ConfigTimeout
    if ($joined -ceq 'apply') { $limit = $script:ApplyTimeout }

    $timedOut = $false
    $code = 1
    $started = $false
    try {
        $command = @(Get-Command -Name spicetify -CommandType Application -ErrorAction Stop)[0]
        $exe = [string]$command.Path
        if ([string]::IsNullOrEmpty($exe)) { throw 'No executable found.' }

        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $exe
        $psi.Arguments = $joined
        $psi.UseShellExecute = $false
        $psi.CreateNoWindow = $true
        $psi.RedirectStandardInput = $true
        $psi.RedirectStandardOutput = $true
        $psi.RedirectStandardError = $true
        $psi.EnvironmentVariables['SPICETIFY_CONFIG'] = $script:Cfg

        $extension = [IO.Path]::GetExtension($exe)
        if ([IO.Path]::DirectorySeparatorChar -eq '\' -and ($extension -eq '.cmd' -or $extension -eq '.bat')) {
            # Preserve support for batch wrappers without interactive input.
            if ($exe -match '["%\r\n]') { throw 'Unsupported Spicetify wrapper path.' }
            $psi.FileName = [IO.Path]::Combine([Environment]::SystemDirectory, 'cmd.exe')
            $psi.Arguments = '/d /s /c ""' + $exe + '" ' + $joined + '"'
        }

        $proc = New-Object System.Diagnostics.Process
        $proc.StartInfo = $psi
        [void]$proc.Start()
        $script:SpiceProc = $proc
        $started = $true
        $proc.StandardInput.Close()
        # Drain output without waiting for EOF: Spotify may inherit these handles.
        [void]$proc.StandardOutput.BaseStream.CopyToAsync([IO.Stream]::Null)
        [void]$proc.StandardError.BaseStream.CopyToAsync([IO.Stream]::Null)

        if ($proc.WaitForExit([int]($limit * 1000))) {
            $code = $proc.ExitCode
            $script:SpiceProc = $null
            $proc.Dispose()
        } else {
            $timedOut = $true
            Stop-Spice
        }
    } catch {
        Stop-Spice
        $code = 1
    }
    if ($timedOut) { Fail "$Message (timed out after $limit seconds)" }
    if (-not $started -or $code -ne 0) { Fail $Message }
}

function Clean-Path([string]$Path) {
    if ([string]::IsNullOrWhiteSpace($Path)) { return $false }
    return -not ($Path -match '[\x00-\x1f]')
}

function Trim-Dir([string]$Path) {
    while ($Path.Length -gt 1 -and ($Path.EndsWith('/') -or $Path.EndsWith('\'))) {
        $root = [IO.Path]::GetPathRoot($Path)
        if ($Path -eq $root) { break }
        $Path = $Path.Substring(0, $Path.Length - 1)
    }
    return $Path
}

function Same-Path([string]$A, [string]$B) {
    $comparison = [StringComparison]::Ordinal
    if ([IO.Path]::DirectorySeparatorChar -eq '\') { $comparison = [StringComparison]::OrdinalIgnoreCase }
    return [string]::Equals($A, $B, $comparison)
}

function Flush-Log {
    $body = "Lowburn v1.4.2 $script:Mode" + [Environment]::NewLine
    foreach ($line in $script:Lines) { $body += $line + [Environment]::NewLine }
    if ($DryRun) {
        foreach ($line in $script:Lines) { Write-Host $line }
        return
    }
    if ($script:LogOk) {
        $d = P 'lowburn'
        $f = P 'lowburn/install.log'
        if (-not (Safe $d) -or -not (Safe $f)) { throw 'Could not write Lowburn install log.' }
        [void][IO.Directory]::CreateDirectory($d)
        if ((Exists $f) -and -not (Plain $f)) { throw 'Could not write Lowburn install log.' }
        [IO.File]::WriteAllText($f, $body, (New-Object System.Text.UTF8Encoding($false)))
    }
}

function Restore-File([string]$Name, [bool]$Had) {
    $dest = P "Extensions/$Name"
    if (-not (Safe $dest)) { throw 'Unsafe rollback path.' }
    if ($Had) {
        [IO.File]::Copy([IO.Path]::Combine($script:Tx, "$Name.prev"), $dest, $true)
    } elseif ([IO.File]::Exists($dest)) {
        [IO.File]::Delete($dest)
    }
}

function Rollback {
    $script:Active = $false
    $ok = $true
    try { if ($script:JsTouched) { Restore-File 'lowburn.js' $script:HadJs } } catch { $ok = $false }
    try { if ($script:LicTouched) { Restore-File 'lowburn.LICENSE.txt' $script:HadLic } } catch { $ok = $false }
    try {
        if ($script:Tx) {
            if (-not (Safe $script:Ini)) { throw 'Unsafe rollback path.' }
            if ($script:HadIni) {
                [IO.File]::Copy([IO.Path]::Combine($script:Tx, 'config.prev'), $script:Ini, $true)
            } elseif ([IO.File]::Exists($script:Ini)) {
                [IO.File]::Delete($script:Ini)
            }
        }
    } catch { $ok = $false }
    try {
        $ext = P 'Extensions'
        if ($script:CreatedExt -and (Safe $ext) -and [IO.Directory]::Exists($ext) -and
            [IO.Directory]::GetFileSystemEntries($ext).Length -eq 0) {
            [IO.Directory]::Delete($ext, $false)
        }
    } catch { }
    if ($ok) {
        Log 'rolled back'
        if ($script:RetainedPending) {
            $script:RetainedPending = $false
            Log 'Extensions/lowgpu-fullscreen.js: kept; previous registration restored'
        }
    } else { Log 'rollback incomplete' }
}

function To-Bit([bool]$Value) { if ($Value) { return '1' } else { return '0' } }

function Write-Journal([string]$Js, [string]$Lic) {
    $data = @(
        ('had_ini=' + (To-Bit $script:HadIni)),
        ('had_js=' + (To-Bit $script:HadJs)),
        ('had_lic=' + (To-Bit $script:HadLic)),
        ('created_ext=' + (To-Bit $script:CreatedExt)),
        ('js=' + $Js),
        ('lic=' + $Lic)
    ) -join [string][char]10
    $tmp = [IO.Path]::Combine($script:Tx, 'journal.tmp')
    [IO.File]::WriteAllText($tmp, $data + [char]10, (New-Object System.Text.UTF8Encoding($false)))
    [IO.File]::Move($tmp, [IO.Path]::Combine($script:Tx, 'journal'))
}

function Commit-Tx {
    $j = [IO.Path]::Combine($script:Tx, 'journal')
    if (-not (Safe $j)) { Fail 'could not commit transaction' }
    [IO.File]::Delete($j)
    $script:Active = $false
}

function Recover-Previous {
    if (-not [IO.Directory]::Exists($script:Cfg)) { return }
    foreach ($d in [IO.Directory]::GetFileSystemEntries($script:Cfg)) {
        if (-not [IO.Path]::GetFileName($d).StartsWith('.lowburn-transaction.', [StringComparison]::Ordinal)) { continue }
        if ($DryRun) { Fail 'a previous interrupted operation needs recovery; run without -DryRun' }
        if (-not (Safe $d) -or -not [IO.Directory]::Exists($d)) { Fail 'refused unsafe previous transaction directory' }
        $allowed = @('journal','journal.tmp','config.prev','lowburn.js.prev','lowburn.LICENSE.txt.prev','lowburn.js.new','lowburn.LICENSE.txt.new','lowburn.js.restore','lowburn.LICENSE.txt.restore', 'cli.timeout')
        foreach ($f in [IO.Directory]::GetFileSystemEntries($d)) {
            if (-not (Plain $f) -or $allowed -cnotcontains [IO.Path]::GetFileName($f)) {
                Fail 'refused unknown or unsafe content in previous transaction directory'
            }
        }
        $journal = [IO.Path]::Combine($d, 'journal')
        $script:Tx = $d
        if ([IO.File]::Exists($journal)) {
            $values = @{}
            foreach ($line in [IO.File]::ReadAllLines($journal)) {
                if ($line -cnotmatch '^(had_ini|had_js|had_lic|created_ext|js|lic)=([01])$') {
                    $script:Tx = ''
                    Fail 'previous transaction journal is invalid'
                }
                $pair = $line.Split('=')
                $values[$pair[0]] = ($pair[1] -eq '1')
            }
            $script:HadIni = [bool]$values['had_ini']
            $script:HadJs = [bool]$values['had_js']
            $script:HadLic = [bool]$values['had_lic']
            $script:CreatedExt = [bool]$values['created_ext']
            $script:JsTouched = [bool]$values['js']
            $script:LicTouched = [bool]$values['lic']
            Rollback
            if ($script:Lines[$script:Lines.Count - 1] -ne 'rolled back') {
                $script:Tx = ''
                Fail 'could not recover previous interrupted operation'
            }
            Log 'recovered previous interrupted operation'
        }
        [IO.Directory]::Delete($d, $true)
        $script:Tx = ''
        $script:HadIni = $false; $script:HadJs = $false; $script:HadLic = $false
        $script:CreatedExt = $false; $script:JsTouched = $false; $script:LicTouched = $false
        $script:CfgTouched = $false
    }
}

function Check-Install {
    try {
        $js = P 'Extensions/lowburn.js'
        $lic = P 'Extensions/lowburn.LICENSE.txt'
        if (-not (Plain $js) -or -not (Plain $lic)) { return $false }
        if ((Hash $js) -cne $NewHash) { return $false }
        if ((Hash $lic) -cne $LicenseHash) { return $false }
        return ((Registered 'lowburn.js') -and -not (Registered 'lowgpu-fullscreen.js'))
    } catch { return $false }
}

function Check-Uninstall {
    return (-not (Registered 'lowburn.js') -and -not (Registered 'lowgpu-fullscreen.js'))
}

function Remove-Known([string]$Rel) {
    $path = P $Rel
    if (-not (Exists $path)) { return }
    if (-not (Matches $Rel)) { Skip $Rel 'hash mismatch or not a regular file'; return }
    if ($script:Mode -eq 'install') { $ok = Check-Install } else { $ok = Check-Uninstall }
    if (-not $ok) {
        Log 'skipped cleanup (verification failed)'
        $script:RemoveFailed = $true
        return
    }
    if (-not (Matches $Rel)) { Skip $Rel 'changed before removal'; return }
    try {
        [IO.File]::Delete($path)
        Log ("removed " + (Clean-Name $Rel))
    } catch {
        Log ("skipped " + (Clean-Name $Rel) + ' (removal failed)')
        $script:RemoveFailed = $true
    }
}

function Remove-Empty([string]$Rel) {
    $path = P $Rel
    if (-not (Safe $path) -or -not [IO.Directory]::Exists($path)) { return $false }
    if ([IO.Directory]::GetFileSystemEntries($path).Length -ne 0) { return $false }
    try {
        [IO.Directory]::Delete($path, $false)
        Log ("removed " + (Clean-Name $Rel))
        return $true
    } catch { return $false }
}

function Clean-Backups {
    Remove-Known 'Extensions/lowgpu-fullscreen.js'
    foreach ($rel in @(Children 'Extensions')) {
        $name = $rel.Substring('Extensions/'.Length)
        if ($name.StartsWith('lowgpu-fullscreen.js.bak-', [StringComparison]::Ordinal) -or
            $name.StartsWith('lowburn.js.bak-', [StringComparison]::Ordinal)) {
            Remove-Known $rel
        }
    }

    $retired = P 'Extensions-retired'
    if (Exists $retired) {
        $all = $true
        $entries = @()
        if (-not (Safe $retired) -or -not [IO.Directory]::Exists($retired)) {
            $all = $false
        } else {
            $entries = @(Children 'Extensions-retired')
            foreach ($rel in $entries) { if (-not (Matches $rel)) { $all = $false } }
        }
        if (-not $all) {
            Skip 'Extensions-retired' 'folder contains unknown, modified or unsafe entries'
        } else {
            foreach ($rel in $entries) { Remove-Known $rel }
            if (-not (Remove-Empty 'Extensions-retired')) { Skip 'Extensions-retired' 'folder not empty' }
        }
    }

    foreach ($base in @('Extensions-backups', 'Extensions-removed')) {
        $d = P $base
        if (-not (Exists $d)) { continue }
        if (-not (Safe $d) -or -not [IO.Directory]::Exists($d)) {
            Skip $base 'unsafe path or symlink'
            continue
        }
        foreach ($sub in @(Children $base)) {
            $known = $false
            if ($base -eq 'Extensions-backups' -and $sub -cmatch '^Extensions-backups/pre-lowgpu-v[0-9]+\.[0-9]+\.[0-9]+-[0-9]{8}-[0-9]{6}$') { $known = $true }
            if ($base -eq 'Extensions-removed' -and $sub -cmatch '^Extensions-removed/[0-9]{8}-[0-9]{6}$') { $known = $true }
            if (-not $known -or -not (Safe (P $sub)) -or -not [IO.Directory]::Exists((P $sub))) {
                Skip $sub 'unknown entry or unsafe path'
                continue
            }
            Remove-Known ($sub + '/lowgpu-fullscreen.js')
            if (-not (Remove-Empty $sub)) {
                foreach ($f in @(Children $sub)) {
                    Skip $f 'saved configuration or unknown file retained'
                }
            }
        }
        [void](Remove-Empty $base)
    }
}

function Prepare-Tx {
    $script:Tx = P ('.lowburn-transaction.' + [Guid]::NewGuid().ToString('N'))
    [void][IO.Directory]::CreateDirectory($script:Tx)
    if (Exists $script:Ini) {
        $script:HadIni = $true
        [IO.File]::Copy($script:Ini, [IO.Path]::Combine($script:Tx, 'config.prev'), $false)
    }
}

$exitCode = 0
try {
    $hasCli = [bool](Get-Command spicetify -ErrorAction SilentlyContinue)
    $script:ConfigTimeout = Get-CliTimeout 'LOWBURN_CONFIG_TIMEOUT' 30
    $script:ApplyTimeout = Get-CliTimeout 'LOWBURN_APPLY_TIMEOUT' 120

    # Discover the configuration directory without invoking Spicetify.
    # config-dir can open a file manager. path userdata can create directories
    # or rewrite configuration, so neither is used, including for dry runs.
    $cfg = ''
    $cfgSource = ''
    if ($PSBoundParameters.ContainsKey('ConfigDir')) {
        $cfg = [string]$ConfigDir
        $cfgSource = '-ConfigDir'
    } elseif ($env:SPICETIFY_CONFIG) {
        $cfg = [string]$env:SPICETIFY_CONFIG
        $cfgSource = 'SPICETIFY_CONFIG'
    } else {
        $candidates = New-Object System.Collections.Generic.List[string]
        $sources = New-Object System.Collections.Generic.List[string]
        if ([IO.Path]::DirectorySeparatorChar -eq '\') {
            if ($env:APPDATA) {
                $candidates.Add([IO.Path]::Combine([string]$env:APPDATA, 'spicetify'))
                $sources.Add('APPDATA')
            }
            if ($env:USERPROFILE) {
                $candidates.Add([IO.Path]::Combine([string]$env:USERPROFILE, '.spicetify'))
                $sources.Add('legacy configuration directory')
            }
        } else {
            if ($env:XDG_CONFIG_HOME) {
                $candidates.Add([IO.Path]::Combine([string]$env:XDG_CONFIG_HOME, 'spicetify'))
                $sources.Add('XDG_CONFIG_HOME')
            }
            if ($env:HOME) {
                $candidates.Add([IO.Path]::Combine([string]$env:HOME, '.config', 'spicetify'))
                $sources.Add('default configuration directory')
                $candidates.Add([IO.Path]::Combine([string]$env:HOME, '.spicetify'))
                $sources.Add('legacy configuration directory')
            }
        }
        for ($i = 0; $i -lt $candidates.Count; $i++) {
            $candidate = $candidates[$i]
            if (-not (Clean-Path $candidate) -or -not (Safe $candidate)) {
                Fail 'refused unsafe configuration directory (traversal, relative path or symlink); nothing changed'
            }
            $candidateIni = [IO.Path]::Combine($candidate, 'config-xpui.ini')
            if ([IO.Directory]::Exists($candidate) -and (Exists $candidateIni)) {
                if (-not (Plain $candidateIni)) { Fail 'refused unsafe configuration file; nothing changed' }
                $cfg = $candidate
                $cfgSource = $sources[$i]
                break
            }
        }
        if ([string]::IsNullOrEmpty($cfg)) {
            Fail 'could not find a Spicetify configuration directory containing config-xpui.ini; initialize Spicetify or rerun with -ConfigDir <absolute-path>; nothing changed'
        }
    }
    if (-not (Clean-Path $cfg)) {
        $cfg = ''
        Fail 'refused unsafe configuration directory (traversal, relative path or symlink)'
    }
    $cfg = Trim-Dir ([string]$cfg)
    if (-not (Safe $cfg) -or $cfg -eq [IO.Path]::GetPathRoot($cfg)) {
        Fail 'refused unsafe configuration directory (traversal, relative path or symlink)'
    }
    if (-not [IO.Directory]::Exists($cfg) -or -not (Plain ([IO.Path]::Combine($cfg, 'config-xpui.ini')))) {
        Fail 'configuration directory must be an existing absolute directory containing a regular config-xpui.ini file; nothing changed'
    }
    $script:Cfg = $cfg
    $script:Ini = P 'config-xpui.ini'

    if (-not (Safe (P 'lowburn')) -or -not (Safe (P 'lowburn/install.log'))) { Fail 'refused unsafe install log path' }
    if ((Exists (P 'lowburn')) -and -not [IO.Directory]::Exists((P 'lowburn'))) { Fail 'refused unsafe install log directory' }
    if ((Exists (P 'lowburn/install.log')) -and -not (Plain (P 'lowburn/install.log'))) { Fail 'refused unsafe install log file' }
    $script:LogOk = $true

    if (-not (Safe (P 'Extensions'))) { Fail 'refused unsafe Extensions directory' }
    if ((Exists (P 'Extensions')) -and -not [IO.Directory]::Exists((P 'Extensions'))) { Fail 'Extensions is not a directory' }
    if (-not (Safe $script:Ini)) { Fail 'refused unsafe configuration file' }
    if ((Exists $script:Ini) -and -not (Plain $script:Ini)) { Fail 'configuration is not a regular file' }
    if (-not $hasCli) { Fail 'Spicetify CLI not found; nothing changed' }

    if ($DryRun) {
        Write-Host "Dry run: configuration directory source: $cfgSource."
    }

    Recover-Previous

    if (-not $Uninstall) {
        $src = [IO.Path]::Combine($PSScriptRoot, 'lowburn.js')
        $licSrc = [IO.Path]::Combine($PSScriptRoot, 'LICENSE')
        if (-not (Plain $src)) { Fail 'lowburn.js is missing, unsafe or a symlink' }
        if (-not (Plain $licSrc)) { Fail 'LICENSE is missing, unsafe or a symlink' }
        if ((Hash $src) -cne $NewHash) { Fail 'package lowburn.js hash verification failed' }
        if ((Hash $licSrc) -cne $LicenseHash) { Fail 'package LICENSE hash verification failed' }

        $target = P 'Extensions/lowburn.js'
        $lt = P 'Extensions/lowburn.LICENSE.txt'
        if ((Exists $target) -and -not (Matches 'Extensions/lowburn.js')) {
            Skip 'Extensions/lowburn.js' 'existing file is modified, unknown or unsafe'
            Fail 'existing lowburn.js was left untouched'
        }
        if ((Exists $lt) -and -not (Matches 'Extensions/lowburn.LICENSE.txt')) {
            Skip 'Extensions/lowburn.LICENSE.txt' 'existing file is modified, unknown or unsafe'
            Fail 'existing license file was left untouched'
        }

        if ($DryRun) {
            Write-Host 'Dry run: would install and verify Extensions/lowburn.js and Extensions/lowburn.LICENSE.txt.'
            $dry = @('Extensions/lowgpu-fullscreen.js')
            foreach ($rel in @(Children 'Extensions')) {
                if ($rel -cmatch '^Extensions/(lowburn|lowgpu-fullscreen)\.js\.bak-') { $dry += $rel }
            }
            $dry += @(Children 'Extensions-retired')
            foreach ($rel in $dry) {
                if (-not (Exists (P $rel))) { continue }
                if (Matches $rel) { Log ("would remove " + (Clean-Name $rel) + ' (after verification)') }
                else { Skip $rel 'hash mismatch or unsafe path' }
            }
        } else {
            [void][IO.Directory]::CreateDirectory($script:Cfg)
            Prepare-Tx
            $script:Active = $true

            if (-not (Exists (P 'Extensions'))) {
                $script:CreatedExt = $true
                [void][IO.Directory]::CreateDirectory((P 'Extensions'))
            }
            if (Exists $target) {
                $script:HadJs = $true
                [IO.File]::Copy($target, [IO.Path]::Combine($script:Tx, 'lowburn.js.prev'), $false)
            }
            if (Exists $lt) {
                $script:HadLic = $true
                [IO.File]::Copy($lt, [IO.Path]::Combine($script:Tx, 'lowburn.LICENSE.txt.prev'), $false)
            }

            $jsNew = [IO.Path]::Combine($script:Tx, 'lowburn.js.new')
            $licNew = [IO.Path]::Combine($script:Tx, 'lowburn.LICENSE.txt.new')
            [IO.File]::Copy($src, $jsNew, $false)
            [IO.File]::Copy($licSrc, $licNew, $false)
            if ((Hash $jsNew) -cne $NewHash) { Fail 'staged lowburn.js hash verification failed' }
            if ((Hash $licNew) -cne $LicenseHash) { Fail 'staged license hash verification failed' }

            Write-Journal '1' '1'
            if (-not $script:HadJs -or (Hash $target) -cne $NewHash) {
                if (-not (Safe $target)) { Fail 'unsafe extension path' }
                if ($script:HadJs -and -not (Matches 'Extensions/lowburn.js')) { Fail 'existing extension changed during installation' }
                $script:JsTouched = $true
                [IO.File]::Copy($jsNew, $target, $true)
            }
            if (-not $script:HadLic -or (Hash $lt) -cne $LicenseHash) {
                if (-not (Safe $lt)) { Fail 'unsafe license path' }
                if ($script:HadLic -and -not (Matches 'Extensions/lowburn.LICENSE.txt')) { Fail 'existing license changed during installation' }
                $script:LicTouched = $true
                [IO.File]::Copy($licNew, $lt, $true)
            }

            if (-not (Plain $target) -or (Hash $target) -cne $NewHash) { Fail 'installed lowburn.js hash verification failed' }
            if (-not (Plain $lt) -or (Hash $lt) -cne $LicenseHash) { Fail 'installed license hash verification failed' }

            $changed = ($script:JsTouched -or $script:LicTouched)
            if (-not (Registered 'lowburn.js')) {
                $script:CfgTouched = $true
                $changed = $true
                Run-Spice @('config', 'extensions', 'lowburn.js') 'could not register lowburn.js'
            }
            if (-not (Safe $script:Ini) -or -not (Registered 'lowburn.js')) { Fail 'Spicetify configuration does not list lowburn.js' }

            if (Registered 'lowgpu-fullscreen.js') {
                $retained = ((Exists (P 'Extensions/lowgpu-fullscreen.js')) -and -not (Matches 'Extensions/lowgpu-fullscreen.js'))
                $script:CfgTouched = $true
                $changed = $true
                Run-Spice @('config', 'extensions', 'lowgpu-fullscreen.js-') 'could not unregister previous extension'
                if (Registered 'lowgpu-fullscreen.js') { Fail 'previous extension is still registered' }
                if ($retained) { $script:RetainedPending = $true }
            }

            if ($changed) { Run-Spice @('apply') 'Spicetify apply failed' }

            if (-not (Check-Install)) { Fail 'installed extension verification failed' }
            if ($script:RetainedPending) {
                Log 'Extensions/lowgpu-fullscreen.js: kept, unregistered'
                $script:RetainedPending = $false
            }
            Flush-Log

            # Cleanup begins only after the new installation is verified.
            Commit-Tx
            Clean-Backups
            if ($script:RemoveFailed) { throw 'Lowburn installed, but some old files could not be removed.' }
            Write-Host 'Lowburn installed. Preferences are migrated on next launch.'
        }
    } else {
        if ($DryRun) {
            Write-Host 'Dry run: would unregister Lowburn.'
            foreach ($name in @('lowburn.js', 'lowburn.LICENSE.txt', 'lowgpu-fullscreen.js')) {
                $rel = "Extensions/$name"
                if (-not (Exists (P $rel))) { continue }
                if (Matches $rel) { Log "would remove $rel" } else { Skip $rel 'hash mismatch or unsafe path' }
            }
        } elseif (-not (Exists $script:Cfg)) {
            Write-Host 'Lowburn is not installed.'
            $script:LogOk = $false
        } else {
            Prepare-Tx
            Write-Journal '0' '0'
            $script:Active = $true
            $changed = $false
            foreach ($name in @('lowburn.js', 'lowgpu-fullscreen.js')) {
                if (Registered $name) {
                    $script:CfgTouched = $true
                    $changed = $true
                    Run-Spice @('config', 'extensions', "$name-") 'could not unregister extension'
                }
            }
            if (-not (Check-Uninstall)) { Fail 'Spicetify configuration still lists the extension' }
            if ($changed) { Run-Spice @('apply') 'Spicetify apply failed' }
            if (-not (Check-Uninstall)) { Fail 'Spicetify configuration still lists the extension' }

            Flush-Log
            Commit-Tx
            Remove-Known 'Extensions/lowburn.js'
            Remove-Known 'Extensions/lowburn.LICENSE.txt'
            Clean-Backups
            if ($script:RemoveFailed) { throw 'Lowburn unregistered, but some files could not be removed.' }
            Write-Host 'Lowburn uninstalled. Saved preferences were kept.'
        }
    }
    $script:Completed = $true
} catch {
    Stop-Spice
    $exitCode = 1
    $msg = 'installation or removal failed'
    if ($_.Exception.Message.StartsWith('Lowburn: ') -or $_.Exception.Message.StartsWith('Lowburn installed') -or $_.Exception.Message.StartsWith('Lowburn unregistered')) {
        $msg = $_.Exception.Message.Replace('Lowburn: ', '')
    }
    [Console]::Error.WriteLine("Lowburn: $msg")
    if ($script:Active) {
        Log "skipped cleanup ($msg)"
        $exitCode = 1
        $script:RolledBack = $true
        Rollback
    } else {
        Log "skipped cleanup ($msg)"
    }
} finally {
    Stop-Spice
    if ($script:Active) {
        $exitCode = 1
        $script:RolledBack = $true
        Log 'skipped cleanup (interrupted)'
        Rollback
    } elseif (-not $script:Completed -and $exitCode -eq 0) {
        $exitCode = 1
        Log 'skipped cleanup (interrupted)'
    }
    if ($script:Tx -and (Safe $script:Tx) -and [IO.Directory]::Exists($script:Tx)) {
        try { [IO.Directory]::Delete($script:Tx, $true) } catch { $exitCode = 1 }
    }
    try { Flush-Log } catch {
        [Console]::Error.WriteLine('Could not write Lowburn install log.')
        $exitCode = 1
    }
    if ($script:RolledBack) { $exitCode = 1 }
    # Ctrl-C can stop PowerShell before it reaches the code after this block.
    if ($exitCode -ne 0) {
        $Host.SetShouldExit([int]$exitCode)
    }
}
if ($script:RolledBack) { $exitCode = 1 }
exit $exitCode
