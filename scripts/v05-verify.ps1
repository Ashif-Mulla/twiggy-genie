# Run from the project root with any development server stopped.
$ErrorActionPreference = "Stop"
$confirmation = Read-Host "Confirm .env points to your TEST database (simulated orders will be created). Type TEST"
if ($confirmation -cne "TEST") { throw "Verification cancelled" }

$commands = @(
    "npm run lint",
    "npx prisma validate",
    "npx prisma generate",
    "npx prisma migrate status",
    "npm run typecheck",
    "npm test",
    "npm run auditdata",
    "npm audit",
    "npm run build",
    "git diff --check"
)
foreach ($command in $commands) {
    Write-Host "`nRUNNING $command" -ForegroundColor Cyan
    Invoke-Expression $command
    if ($LASTEXITCODE -ne 0) { throw "Failed: $command" }
}

$port = 3015
$baseUrl = "http://127.0.0.1:$port"
if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
    throw "Port $port is occupied. Stop the existing server or change the port in this script."
}
$stdout = Join-Path ([System.IO.Path]::GetTempPath()) ("twiggy-v05-" + [guid]::NewGuid() + ".log")
$stderr = "$stdout.err"
$oldBase = $env:EVAL_BASE_URL
$server = $null
try {
    $server = Start-Process -FilePath "node.exe" -ArgumentList @("node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", "$port") -WorkingDirectory (Get-Location).Path -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
    $ready = $false
    for ($i = 0; $i -lt 45; $i++) {
        if ($server.HasExited) { throw "Test server exited. See $stderr" }
        try {
            $res = Invoke-WebRequest -Uri "$baseUrl/genie" -UseBasicParsing -TimeoutSec 3
            if ($res.StatusCode -eq 200) { $ready = $true; break }
        } catch { Start-Sleep -Seconds 1 }
    }
    if (-not $ready) { throw "Test server did not become ready. See $stderr" }
    $env:EVAL_BASE_URL = $baseUrl
    node scripts/v05-targeted.mjs
    if ($LASTEXITCODE -ne 0) { throw "Targeted checks failed. Inspect eval-results-v05-targeted/results.json." }
} finally {
    if ($server -and -not $server.HasExited) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
    if ($null -eq $oldBase) { Remove-Item Env:EVAL_BASE_URL -ErrorAction SilentlyContinue } else { $env:EVAL_BASE_URL = $oldBase }
}
Write-Host "`nV0.5 VERIFICATION PASSED - REVIEW THE EVIDENCE BEFORE RELEASING" -ForegroundColor Green
Get-Content .\eval-results-v05-targeted\summary.md
git status --short
