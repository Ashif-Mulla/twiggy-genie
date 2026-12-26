
$ErrorActionPreference = "Stop"

$baseUrl = "http://localhost:3000"

$script:passed = 0
$script:failed = 0

function Assert-Test {
    param(
        [string]$Name,
        [bool]$Condition
    )

    if ($Condition) {
        $script:passed++

        Write-Host "[PASS] $Name" `
            -ForegroundColor Green
    }
    else {
        $script:failed++

        Write-Host "[FAIL] $Name" `
            -ForegroundColor Red
    }
}

function New-TestUser {
    $body = @{
        diet = "veg"
        city = "Bengaluru"
        allergens = @("peanut")
        budget = 300
    } | ConvertTo-Json

    $user = Invoke-RestMethod `
        -Uri "$baseUrl/api/eval/token" `
        -Method POST `
        -ContentType "application/json" `
        -Body $body

    if (-not $user.token) {
        throw "Authentication failed"
    }

    return @{
        Authorization = "Bearer $($user.token)"
        Accept = "application/json, text/event-stream"
        "MCP-Protocol-Version" = "2025-11-25"
    }
}

function Invoke-McpTool {
    param(
        [hashtable]$Headers,
        [string]$ToolName,
        [hashtable]$ToolArgs = @{}
    )

    $body = @{
        jsonrpc = "2.0"
        id = Get-Random -Minimum 1 -Maximum 999999
        method = "tools/call"

        params = @{
            name = $ToolName
            arguments = $ToolArgs
        }
    } | ConvertTo-Json -Depth 15

    return Invoke-RestMethod `
        -Uri "$baseUrl/mcp" `
        -Method POST `
        -Headers $Headers `
        -ContentType "application/json" `
        -Body $body
}

function Test-McpSuccess {
    param($Response)

    return (
        ($null -eq $Response.error) -and
        ($Response.result.isError -ne $true) -and
        ($Response.result.structuredContent.success -eq $true)
    )
}

function Test-McpError {
    param($Response)

    return (
        ($null -ne $Response.error) -or
        ($Response.result.isError -eq $true)
    )
}

Write-Host ""
Write-Host "TWIGGY GENIE MCP LIFECYCLE TESTS" `
    -ForegroundColor Cyan

Write-Host "===================================="

# Create independent users

$userA = New-TestUser
$userB = New-TestUser

Assert-Test "Independent users created" `
    ($userA.Authorization -ne $userB.Authorization)

# Verify tool discovery

$listBody = @{
    jsonrpc = "2.0"
    id = 1
    method = "tools/list"
    params = @{}
} | ConvertTo-Json -Depth 10

$list = Invoke-RestMethod `
    -Uri "$baseUrl/mcp" `
    -Method POST `
    -Headers $userA `
    -ContentType "application/json" `
    -Body $listBody

$expectedTools = @(
    "search_restaurants",
    "get_menu",
    "add_to_cart",
    "view_cart",
    "preview_order",
    "place_order",
    "track_order",
    "cancel_order"
)

$actualTools = @(
    $list.result.tools |
        ForEach-Object { $_.name }
)

Assert-Test "At least eight MCP tools registered" `
    ($actualTools.Count -ge 8)

$differences = @(
    Compare-Object `
        -ReferenceObject $expectedTools `
        -DifferenceObject $actualTools | Where-Object { $_.SideIndicator -eq "<=" }
)

Assert-Test "All required tool names present" `
    ($differences.Count -eq 0)

# ========================================
# CREATE TEST ORDER
# ========================================

Write-Host ""
Write-Host "SECTION 1: CREATE ORDER" `
    -ForegroundColor Cyan

$add = Invoke-McpTool `
    -Headers $userA `
    -ToolName "add_to_cart" `
    -ToolArgs @{
        dishId = "D2118"
        quantity = 1
    }

Assert-Test "Valid dish added" `
    (Test-McpSuccess $add)

if (-not (Test-McpSuccess $add)) {
    throw "Cart creation failed"
}

$preview = Invoke-McpTool `
    -Headers $userA `
    -ToolName "preview_order"

Assert-Test "Order preview created" `
    (Test-McpSuccess $preview)

if (-not (Test-McpSuccess $preview)) {
    throw "Preview creation failed"
}

$confirmationId = `
    $preview.result.structuredContent.confirmationId

$placed = Invoke-McpTool `
    -Headers $userA `
    -ToolName "place_order" `
    -ToolArgs @{
        confirmationId = $confirmationId
        approved = $true
        action = "place"
    }

Assert-Test "Order successfully placed" `
    (Test-McpSuccess $placed)

if (-not (Test-McpSuccess $placed)) {
    throw "Order placement failed"
}

$orderId = `
    $placed.result.structuredContent.orderId

Assert-Test "Order ID generated" `
    (-not [string]::IsNullOrEmpty($orderId))

# ========================================
# TRACK ORDER
# ========================================

Write-Host ""
Write-Host "SECTION 2: TRACKING" `
    -ForegroundColor Cyan

$tracked = Invoke-McpTool `
    -Headers $userA `
    -ToolName "track_order" `
    -ToolArgs @{
        orderId = $orderId
    }

Assert-Test "Owner can track order" `
    (Test-McpSuccess $tracked)

if (-not (Test-McpSuccess $tracked)) {
    throw "Order tracking failed"
}

$tracking = $tracked.result.structuredContent

Assert-Test "Tracking returns correct order ID" `
    ($tracking.orderId -eq $orderId)

Assert-Test "Tracking returns correct total" `
    ($tracking.total -eq 272)

Assert-Test "Tracking currency is INR" `
    ($tracking.currency -eq "INR")

Assert-Test "Order contains correct dish" `
    ($tracking.items[0].dishId -eq "D2118")

Assert-Test "Active order has remaining ETA" `
    ($tracking.remainingMinutes -gt 0)

Assert-Test "Order has status history" `
    ($tracking.history.Count -ge 1)

Assert-Test "First status is PLACED" `
    ($tracking.history[0].status -eq "PLACED")

Assert-Test "Order is not terminal" `
    ($tracking.isTerminal -eq $false)

Assert-Test "Cancellation available before dispatch" `
    ($tracking.canCancel -eq $true)

Assert-Test "Next status event available" `
    ($null -ne $tracking.nextEvent)

# Foreign user tracking

$foreignTrack = Invoke-McpTool `
    -Headers $userB `
    -ToolName "track_order" `
    -ToolArgs @{
        orderId = $orderId
    }

Assert-Test "Foreign order tracking rejected" `
    (Test-McpError $foreignTrack)

# Unknown order

$unknownTrack = Invoke-McpTool `
    -Headers $userA `
    -ToolName "track_order" `
    -ToolArgs @{
        orderId = [guid]::NewGuid().ToString()
    }

Assert-Test "Unknown order tracking rejected" `
    (Test-McpError $unknownTrack)

# Invalid order ID

$invalidTrack = Invoke-McpTool `
    -Headers $userA `
    -ToolName "track_order" `
    -ToolArgs @{
        orderId = "invalid-order"
    }

Assert-Test "Invalid order ID rejected" `
    (Test-McpError $invalidTrack)

# ========================================
# CANCELLATION
# ========================================

Write-Host ""
Write-Host "SECTION 3: CANCELLATION" `
    -ForegroundColor Cyan

$foreignCancel = Invoke-McpTool `
    -Headers $userB `
    -ToolName "cancel_order" `
    -ToolArgs @{
        orderId = $orderId
    }

Assert-Test "Foreign cancellation rejected" `
    (Test-McpError $foreignCancel)

$unknownCancel = Invoke-McpTool `
    -Headers $userA `
    -ToolName "cancel_order" `
    -ToolArgs @{
        orderId = [guid]::NewGuid().ToString()
    }

Assert-Test "Unknown order cancellation rejected" `
    (Test-McpError $unknownCancel)

# Simulated user cancellation request

$cancelled = Invoke-McpTool `
    -Headers $userA `
    -ToolName "cancel_order" `
    -ToolArgs @{
        orderId = $orderId
    }

Assert-Test "Owner can cancel order" `
    (Test-McpSuccess $cancelled)

if (-not (Test-McpSuccess $cancelled)) {
    throw "Cancellation failed"
}

$cancelData = $cancelled.result.structuredContent

Assert-Test "Status is CANCELLED" `
    ($cancelData.status -eq "CANCELLED")

Assert-Test "Cancelled order is terminal" `
    ($cancelData.isTerminal -eq $true)

Assert-Test "Cancelled order ETA is zero" `
    ($cancelData.remainingMinutes -eq 0)

Assert-Test "Cancellation cannot be repeated" `
    ($cancelData.canCancel -eq $false)

Assert-Test "Cancellation timestamp recorded" `
    ($null -ne $cancelData.cancelledAt)

$duplicate = Invoke-McpTool `
    -Headers $userA `
    -ToolName "cancel_order" `
    -ToolArgs @{
        orderId = $orderId
    }

Assert-Test "Duplicate cancellation rejected" `
    (Test-McpError $duplicate)

# ========================================
# FINAL STATUS
# ========================================

Write-Host ""
Write-Host "SECTION 4: FINAL STATUS" `
    -ForegroundColor Cyan

$finalTrack = Invoke-McpTool `
    -Headers $userA `
    -ToolName "track_order" `
    -ToolArgs @{
        orderId = $orderId
    }

Assert-Test "Cancelled order remains trackable" `
    (Test-McpSuccess $finalTrack)

$finalData = $finalTrack.result.structuredContent

Assert-Test "Final tracking status is CANCELLED" `
    ($finalData.status -eq "CANCELLED")

Assert-Test "Final tracking ETA is zero" `
    ($finalData.remainingMinutes -eq 0)

Assert-Test "No next status after cancellation" `
    ($null -eq $finalData.nextEvent)

$lastEvent = $finalData.history |
    Select-Object -Last 1

Assert-Test "Final history event is CANCELLED" `
    ($lastEvent.status -eq "CANCELLED")

$history = Invoke-RestMethod `
    -Uri "$baseUrl/api/orders" `
    -Method GET `
    -Headers $userA

Assert-Test "Exactly one order exists" `
    ($history.summary.totalOrders -eq 1)

Assert-Test "Exactly one cancelled order exists" `
    ($history.summary.cancelledOrders -eq 1)

Assert-Test "No active orders remain" `
    ($history.summary.activeOrders -eq 0)

# ========================================
# UNAUTHORIZED ACCESS
# ========================================

Write-Host ""
Write-Host "SECTION 5: AUTHENTICATION" `
    -ForegroundColor Cyan

$unauthorizedStatus = 0

try {
    Invoke-RestMethod `
        -Uri "$baseUrl/mcp" `
        -Method POST `
        -Headers @{
            Accept = "application/json, text/event-stream"
        } `
        -ContentType "application/json" `
        -Body $listBody |
        Out-Null
}
catch {
    if ($_.Exception.Response) {
        $unauthorizedStatus = `
            [int]$_.Exception.Response.StatusCode
    }
}

Assert-Test "Unauthenticated MCP request rejected" `
    ($unauthorizedStatus -eq 401)

# ========================================
# SUMMARY
# ========================================

Write-Host ""
Write-Host "===================================="
Write-Host "MCP LIFECYCLE TEST SUMMARY"
Write-Host "===================================="

Write-Host "Passed: $script:passed" `
    -ForegroundColor Green

Write-Host "Failed: $script:failed" `
    -ForegroundColor Red

Write-Host "Total: $($script:passed + $script:failed)"

if ($script:failed -gt 0) {
    exit 1
}

Write-Host "ALL MCP LIFECYCLE TESTS PASSED" `
    -ForegroundColor Green

exit 0
