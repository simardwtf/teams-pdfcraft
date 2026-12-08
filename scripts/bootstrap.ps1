<#
  Windows bootstrap. Safe to run repeatedly: each tool is checked, installed only if missing,
  PATH is refreshed, then re-checked. No sudo, no Azure CLI, no Visual Studio, no Teams app.
  Usage:  powershell -ExecutionPolicy Bypass -File scripts\bootstrap.ps1 [-NeedRust]
  Rust is only needed if PdfCraft's wasm has to be rebuilt.
#>
param([switch]$NeedRust)
$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot

function Update-SessionPath {
  $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $user = [Environment]::GetEnvironmentVariable('Path', 'User')
  $env:Path = "$machine;$user;$env:APPDATA\npm;$env:USERPROFILE\.cargo\bin"
}
function Test-Cmd($name) { [bool](Get-Command $name -ErrorAction SilentlyContinue) }

if (-not (Test-Cmd winget)) {
  Write-Error 'winget is missing. Install "App Installer" from the Microsoft Store, then run this again.'
  exit 1
}

function Ensure-Winget($cmd, $id) {
  if (-not (Test-Cmd $cmd)) {
    Write-Host "Installing $id ..."
    winget install --id $id -e --accept-package-agreements --accept-source-agreements
    Update-SessionPath
  }
  if (-not (Test-Cmd $cmd)) { Write-Error "$cmd still not found after installing $id. Open a new terminal and re-run."; exit 1 }
  Write-Host ("{0,-6} {1}" -f $cmd, ((& $cmd --version) | Select-Object -First 1))
}

Update-SessionPath
Ensure-Winget git 'Git.Git'
Ensure-Winget gh 'GitHub.cli'
Ensure-Winget node 'OpenJS.NodeJS.LTS'

$nodeMajor = [int]((node -p "process.versions.node.split('.')[0]"))
if ($nodeMajor -lt 22) { Write-Error "Node $nodeMajor found, need 22 or newer."; exit 1 }

# pnpm: exact version pinned in package.json "packageManager" (never pnpm@latest).
$pkg = Get-Content (Join-Path $RepoRoot 'package.json') -Raw | ConvertFrom-Json
$pinned = ($pkg.packageManager -replace '^pnpm@', '')
$have = $null
if (Test-Cmd pnpm) { $have = (pnpm --version) }
if ($have -ne $pinned) {
  if (Test-Cmd corepack) {
    corepack enable
    corepack prepare "pnpm@$pinned" --activate
  } else {
    npm install -g "pnpm@$pinned"
  }
  Update-SessionPath
  if ((Test-Cmd pnpm) -and ((pnpm --version) -ne $pinned)) {
    npm install -g "pnpm@$pinned"   # corepack could not provide the pin; fall back
    Update-SessionPath
  }
}
if (-not (Test-Cmd pnpm) -or ((pnpm --version) -ne $pinned)) { Write-Error "pnpm $pinned not available."; exit 1 }
Write-Host "pnpm   $(pnpm --version)"

# Agents Toolkit CLI (command: atk), global, used only to validate and package the manifest.
if (-not (Test-Cmd atk)) {
  npm install -g '@microsoft/m365agentstoolkit-cli'
  Update-SessionPath
}
if (-not (Test-Cmd atk)) { Write-Error 'atk still not found after npm install -g @microsoft/m365agentstoolkit-cli.'; exit 1 }
Write-Host "atk    $(atk --version | Select-Object -Last 1)"

if ($NeedRust) {
  if (-not (Test-Cmd rustup)) {
    winget install --id Rustlang.Rustup -e --accept-package-agreements --accept-source-agreements
    Update-SessionPath
  }
  rustup default stable
  rustup target add wasm32-unknown-unknown
  Write-Host "rustc  $(rustc --version)"
  Write-Host "cargo  $(cargo --version)"
}

# Install repo deps from the lockfile, then download and verify the pinned PdfCraft engine for the dev server.
Push-Location $RepoRoot
try {
  pnpm install --frozen-lockfile
  if ($LASTEXITCODE -ne 0) { Write-Error 'pnpm install failed.'; exit 1 }
  pnpm fetch:engine
  if ($LASTEXITCODE -ne 0) { Write-Error 'pnpm fetch:engine failed (download or checksum).'; exit 1 }
} finally { Pop-Location }
Write-Host 'Bootstrap OK.'
