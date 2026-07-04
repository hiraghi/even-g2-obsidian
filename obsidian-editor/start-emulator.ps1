param(
  [string]$BaseUrl = "http://localhost:8788",
  [int]$Port = 5174
)

$ErrorActionPreference = "Stop"
$AppDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ClientDir = Join-Path $AppDir "client"

# Optional local overrides (git-ignored). Copy start-emulator.local.ps1.example
# to start-emulator.local.ps1 and set $BaseUrl etc. for your own environment.
$LocalConfig = Join-Path $AppDir "start-emulator.local.ps1"
if ((Test-Path $LocalConfig) -and -not $PSBoundParameters.ContainsKey("BaseUrl")) {
  . $LocalConfig
}

$ClientUrl = "http://127.0.0.1:$Port/?baseUrl=$([uri]::EscapeDataString($BaseUrl))"

function Wait-HttpOk([string]$Url, [int]$TimeoutSeconds) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  do {
    try {
      $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
      if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 500) { return }
    } catch {
      Start-Sleep -Milliseconds 500
    }
  } while ((Get-Date) -lt $deadline)
  throw "Timed out waiting for $Url"
}

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
  throw "npm was not found in PATH. Install Node.js and retry."
}

if (-not (Test-Path (Join-Path $ClientDir "node_modules"))) {
  Push-Location $ClientDir
  try { npm install } finally { Pop-Location }
}

try {
  Invoke-WebRequest -Uri "http://127.0.0.1:$Port/" -UseBasicParsing -TimeoutSec 2 | Out-Null
  Write-Host "Obsidian Editor client is already running on port $Port."
} catch {
  Write-Host "Starting Obsidian Editor client on port $Port ..."
  Start-Process powershell.exe -ArgumentList @(
    "-NoExit",
    "-ExecutionPolicy", "Bypass",
    "-Command",
    "cd '$ClientDir'; npm run dev -- --host 127.0.0.1 --port $Port"
  ) -WindowStyle Normal | Out-Null

  Wait-HttpOk "http://127.0.0.1:$Port/" 30
}

Write-Host "Starting EvenHub simulator: $ClientUrl"
Start-Process powershell.exe -ArgumentList @(
  "-NoExit",
  "-ExecutionPolicy", "Bypass",
  "-Command",
  "cd '$ClientDir'; npx evenhub-simulator '$ClientUrl'"
) -WindowStyle Normal | Out-Null

Write-Host "Done. Default vault API baseUrl: $BaseUrl"
