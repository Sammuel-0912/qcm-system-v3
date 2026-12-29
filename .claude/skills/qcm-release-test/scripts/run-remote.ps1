# Step 3: browser E2E and the multi-user test against the qcm-v3 test site (writes fake data).
# The USER runs this and types the admin password; it stays in this process and is never written to disk.
# Usage: powershell -ExecutionPolicy Bypass -File run-remote.ps1 -Url https://qcm-v3.<account>.workers.dev
param([Parameter(Mandatory = $true)][string]$Url, [int]$Users = 5, [int]$Seconds = 45)
$ErrorActionPreference = 'Stop'
if (([uri]$Url).Scheme -ne 'https' -or ([uri]$Url).Host -notmatch '^qcm-v3\.[a-z0-9-]+\.workers\.dev$') { throw 'Only the qcm-v3 test site is allowed. Never run this on production.' }
$Url = $Url.TrimEnd('/')
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$OutputEncoding = [Text.Encoding]::UTF8
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..\..')).Path
$base = Join-Path $env:USERPROFILE '.qcm-test'
$out = Join-Path $base ('remote\' + (Get-Date -Format 'MMdd-HHmmss'))
New-Item -ItemType Directory -Force $out | Out-Null

function ConvertTo-Plain($s) { (New-Object Net.NetworkCredential('', $s)).Password }
$user = Read-Host 'qcm-v3 admin username'
$adminPw = ConvertTo-Plain (Read-Host 'qcm-v3 admin password (hidden)' -AsSecureString)

# Password of the 17 test accounts: random, encrypted for this Windows user, reused on every run
$store = Join-Path $base 'test-pass.dpapi'
if (Test-Path $store) {
  $testPw = ConvertTo-Plain (Get-Content $store | ConvertTo-SecureString)
} else {
  $bytes = New-Object byte[] 18
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $testPw = 'T1-' + ([Convert]::ToBase64String($bytes) -replace '[^A-Za-z0-9]', 'x')
  ConvertTo-SecureString $testPw -AsPlainText -Force | ConvertFrom-SecureString | Out-File $store
}

Push-Location (Join-Path $repo 'backend')
try {
  $env:PYTHONIOENCODING = 'utf-8'
  $env:E2E_BASE = $Url; $env:E2E_ADMIN_USERNAME = $user; $env:E2E_ADMIN_PASSWORD = $adminPw
  $env:E2E_PASSWORD = $testPw; $env:E2E_TEMP = Join-Path $out 'e2e'
  cmd /c "node ..\frontend\e2e\run.mjs 2>&1" | Tee-Object (Join-Path $out 'e2e.txt')
  $env:QCM_ADMIN_USERNAME = $user; $env:QCM_ADMIN_PASSWORD = $adminPw
  $env:PRODSIM_REMOTE = '1'; $env:PRODSIM_PASSWORD = $testPw
  cmd /c "python -X utf8 -m tests.prodsim.simulate --url $Url --users $Users --seconds $Seconds 2>&1" | Tee-Object (Join-Path $out 'sim.txt')
} finally {
  Pop-Location
  foreach ($k in 'E2E_BASE','E2E_ADMIN_USERNAME','E2E_ADMIN_PASSWORD','E2E_PASSWORD','E2E_TEMP','QCM_ADMIN_USERNAME','QCM_ADMIN_PASSWORD','PRODSIM_REMOTE','PRODSIM_PASSWORD') {
    Remove-Item "Env:$k" -ErrorAction SilentlyContinue
  }
}
Write-Host "DONE. Results: $out"
