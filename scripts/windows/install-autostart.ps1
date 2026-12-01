# Makes the BIOBUZZ laptop start everything by itself at login:
#   - the site (start-site-hidden.vbs, no window, restarts if it crashes)
#   - the TV view (open-tv.bat: Edge fullscreen on /split)   [skip with -NoTv]
# Optional:
#   -Firewall  allow phones on the network to reach port 8420 (needs an admin PowerShell)
#   -Power     never sleep / keep running with the lid closed while plugged in
# Undo: .\install-autostart.ps1 -Remove
param([switch]$NoTv, [switch]$Firewall, [switch]$Power, [switch]$Remove, [int]$Port = 8420)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$startup = [Environment]::GetFolderPath('Startup')
$sh = New-Object -ComObject WScript.Shell

function Add-Shortcut($name, $target, $arguments) {
  $lnk = $sh.CreateShortcut((Join-Path $startup $name))
  $lnk.TargetPath = $target
  $lnk.Arguments = $arguments
  $lnk.WorkingDirectory = $here
  $lnk.WindowStyle = 7  # minimized
  $lnk.Save()
  Write-Host "  startup shortcut: $name"
}

if ($Remove) {
  Remove-Item (Join-Path $startup 'BIOBUZZ site.lnk'), (Join-Path $startup 'BIOBUZZ TV.lnk') -ErrorAction SilentlyContinue
  Write-Host 'Removed the startup shortcuts. (Firewall rule and power settings are left as they are.)'
  exit
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js is not installed (or not on PATH). Install the LTS from nodejs.org first.' }
Write-Host "Node $(node -v) found."

Add-Shortcut 'BIOBUZZ site.lnk' "$env:WINDIR\System32\wscript.exe" "`"$here\start-site-hidden.vbs`""
if (-not $NoTv) { Add-Shortcut 'BIOBUZZ TV.lnk' "$here\open-tv.bat" '' }

if ($Firewall) {
  $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  if (-not $isAdmin) { Write-Warning 'Firewall: skipped, run PowerShell as Administrator for -Firewall.' }
  else {
    Get-NetFirewallRule -DisplayName 'BIOBUZZ site' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    New-NetFirewallRule -DisplayName 'BIOBUZZ site' -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Private,Domain | Out-Null
    Write-Host "  firewall: port $Port open on private/domain networks (set the Wi-Fi to Private)"
  }
}

if ($Power) {
  powercfg /change standby-timeout-ac 0
  powercfg /change monitor-timeout-ac 0
  powercfg /change hibernate-timeout-ac 0
  # lid close action on AC = do nothing
  powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
  powercfg /setactive SCHEME_CURRENT
  Write-Host '  power: never sleeps on charger, closing the lid does nothing'
}

Write-Host ''
Write-Host 'Done. Starting it now...'
Start-Process "$env:WINDIR\System32\wscript.exe" "`"$here\start-site-hidden.vbs`""
if (-not $NoTv) { Start-Process "$here\open-tv.bat" -WindowStyle Minimized }
