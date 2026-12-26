param([switch]$Browser)
$ErrorActionPreference = "Stop"
$env:GIT_PAGER = "cat"
if (-not (Test-Path "./package.json")) { throw "Run from the Twiggy Genie project root." }
if ((Read-Host "Confirm .env points to a TEST database; simulated orders and demo accounts will be created. Type TEST") -cne "TEST") { throw "Cancelled." }

$env:V08_TEST_DATABASE = "YES"
$env:V08_BASE_URL = "http://127.0.0.1:3138"
function Run-Checked([string]$Command) {
    Write-Host "`nRUNNING $Command" -ForegroundColor Cyan
    Invoke-Expression $Command
    if ($LASTEXITCODE -ne 0) { throw "Failed: $Command" }
}
$server = $null
try {
    @(
        "npm run lint",
        "npx prisma validate",
        "npx prisma generate",
        "npx prisma migrate deploy",
        "npx prisma migrate status",
        "npm run typecheck",
        "npm test",
        "npm run auditdata",
        "npm audit",
        "node --import tsx scripts/v08-shopping-integration.ts",
        "npm run build",
        "git --no-pager diff --check"
    ) | ForEach-Object { Run-Checked $_ }
    # Start the freshly built application on a separate loopback port.
    try { $existing = Invoke-WebRequest -Uri "$env:V08_BASE_URL/genie" -UseBasicParsing -TimeoutSec 2 } catch { $existing = $null }
    if ($existing) { throw "Port 3138 is already in use. Stop that server before retrying." }
    $server = Start-Process -FilePath "node.exe" -ArgumentList @("node_modules/next/dist/bin/next", "start", "--port", "3138", "--hostname", "127.0.0.1") -PassThru -WindowStyle Hidden
    $ready = $false
    foreach ($attempt in 1..30) {
        if ($server.HasExited) { throw "Test application failed to start." }
        try {
            $health = Invoke-WebRequest -Uri "$env:V08_BASE_URL/genie" -UseBasicParsing -TimeoutSec 2
            if ($health.StatusCode -eq 200) { $ready = $true; break }
        } catch { Start-Sleep -Seconds 1 }
    }
    if (-not $ready) { throw "Test application did not become ready." }
    Run-Checked "node scripts/v09-http.mjs"
    Run-Checked "node scripts/v08-http-smoke.mjs"
    if ($Browser) {
        Run-Checked "npx playwright install chromium"
        Run-Checked "node scripts/v08-browser-smoke.mjs"
    } else {
        Write-Host "Optional actual browser check: re-run with -Browser (installs Playwright Chromium if needed)."
    }
    Write-Host "`nV0.9 VERIFICATION PASSED" -ForegroundColor Green
} finally {
    if ($server -and -not $server.HasExited) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
    Remove-Item Env:V08_TEST_DATABASE -ErrorAction SilentlyContinue
    Remove-Item Env:V08_BASE_URL -ErrorAction SilentlyContinue
}
