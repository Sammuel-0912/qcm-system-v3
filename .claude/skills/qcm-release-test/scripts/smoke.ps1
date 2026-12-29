# Read-only smoke test (steps 2 and 4). The USER runs this and types the password.
# Usage: powershell -ExecutionPolicy Bypass -File smoke.ps1 -Url http://<VM IP>:8080
# Leave the username empty to run only the checks that need no login.
param([Parameter(Mandatory = $true)][string]$Url)
[Console]::OutputEncoding = [Text.Encoding]::UTF8
try {
  $env:SMOKE_USERNAME = Read-Host 'username (empty = skip login checks)'
  if ($env:SMOKE_USERNAME) {
    $env:SMOKE_PASSWORD = (New-Object Net.NetworkCredential('', (Read-Host 'password (hidden)' -AsSecureString))).Password
  }
  node (Join-Path $PSScriptRoot 'smoke.mjs') $Url
} finally {
  Remove-Item Env:SMOKE_USERNAME, Env:SMOKE_PASSWORD -ErrorAction SilentlyContinue
}
