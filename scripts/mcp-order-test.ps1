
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
    param(
        [int]$Budget = 300
    )

    $body = @{
        diet = "veg"
        city = "Bengaluru"
        allergens = @("peanut")
        budget = $Budget
    } | ConvertTo-Json

    $user = Invoke-RestMethod `
        -Uri "$baseUrl/api/eval/token" `
        -Method POST `
        -ContentType "application/json" `
        -Body $body

    if (-not $user.token) {
        throw "Failed to create test user"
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
Write-Host "TWIGGY GENIE MCP ORDER TESTS" `
    -ForegroundColor Cyan

Write-Host "===================================="

# Create independent users

$userA = New-TestUser -Budget 300
$userB = New-TestUser -Budget 300
$userC = New-TestUser -Budget 3000

Assert-Test "Independent authenticated users" `
    ($userA.Authorization -ne $userB.Authorization)

# ========================================
# NORMAL ORDER
# ========================================

Write-Host ""
Write-Host "SECTION 1: NORMAL ORDER" `
    -ForegroundColor Cyan

$empty = Invoke-McpTool `
    -Headers $userA `
    -ToolName "preview_order"

Assert-Test "Empty cart preview rejected" `
    (Test-McpError $empty)

$add = Invoke-McpTool `
    -Headers $userA `
    -ToolName "add_to_cart" `
    -ToolArgs @{
        dishId = "D2118"
        quantity = 1

        constraints = @{
            budget = 300
            minSpiceLevel = 2
            maxEtaMinutes = 30
            allergens = @("peanut")
        }
    }

Assert-Test "Valid dish added" `
    (Test-McpSuccess $add)

Assert-Test "Cart total equals 272" `
    ($add.result.structuredContent.cart.total -eq 272)

$preview = Invoke-McpTool `
    -Headers $userA `
    -ToolName "preview_order"

Assert-Test "Order preview generated" `
    (Test-McpSuccess $preview)

$data = $preview.result.structuredContent

if (-not (Test-McpSuccess $preview)) {
    throw "Cannot continue without a valid preview"
}

$confirmationId = $data.confirmationId

Assert-Test "Confirmation token length is 64" `
    ($confirmationId.Length -eq 64)

Assert-Test "Preview does not place order" `
    ($data.orderPlaced -eq $false)

Assert-Test "Consent is required" `
    ($data.requiresUserConsent -eq $true)

Assert-Test "No extra confirmation for 272 INR" `
    ($data.requiresAdditionalConfirmation -eq $false)

# ========================================
# SECURITY TESTS
# ========================================

Write-Host ""
Write-Host "SECTION 2: CONFIRMATION SECURITY" `
    -ForegroundColor Cyan

$denied = Invoke-McpTool `
    -Headers $userA `
    -ToolName "place_order" `
    -ToolArgs @{
        confirmationId = $confirmationId
        approved = $false
        action = "place"
    }

Assert-Test "False approval rejected" `
    (Test-McpError $denied)

$foreign = Invoke-McpTool `
    -Headers $userB `
    -ToolName "place_order" `
    -ToolArgs @{
        confirmationId = $confirmationId
        approved = $true
        action = "place"
    }

Assert-Test "Foreign confirmation rejected" `
    (Test-McpError $foreign)

$invalid = Invoke-McpTool `
    -Headers $userA `
    -ToolName "place_order" `
    -ToolArgs @{
        confirmationId = ("a" * 64)
        approved = $true
        action = "place"
    }

Assert-Test "Unknown confirmation rejected" `
    (Test-McpError $invalid)

# Simulated explicit approval by test client

$placed = Invoke-McpTool `
    -Headers $userA `
    -ToolName "place_order" `
    -ToolArgs @{
        confirmationId = $confirmationId
        approved = $true
        action = "place"
    }

Assert-Test "Valid order placement succeeds" `
    (Test-McpSuccess $placed)

if (-not (Test-McpSuccess $placed)) {
    $placed | ConvertTo-Json -Depth 15
    throw "Order placement failed"
}

$order = $placed.result.structuredContent

Assert-Test "Order marked as placed" `
    ($order.orderPlaced -eq $true)

Assert-Test "Order total equals 272" `
    ($order.total -eq 272)

Assert-Test "Order ID generated" `
    (-not [string]::IsNullOrEmpty($order.orderId))

Assert-Test "Initial status is PLACED" `
    ($order.status -eq "PLACED")

$replay = Invoke-McpTool `
    -Headers $userA `
    -ToolName "place_order" `
    -ToolArgs @{
        confirmationId = $confirmationId
        approved = $true
        action = "place"
    }

Assert-Test "Confirmation replay rejected" `
    (Test-McpError $replay)

$cart = Invoke-McpTool `
    -Headers $userA `
    -ToolName "view_cart"

Assert-Test "Cart cleared after order" `
    (
        (Test-McpSuccess $cart) -and
        ($cart.result.structuredContent.cart.itemCount -eq 0)
    )

$history = Invoke-RestMethod `
    -Uri "$baseUrl/api/orders" `
    -Method GET `
    -Headers $userA

Assert-Test "Exactly one order created" `
    ($history.summary.totalOrders -eq 1)

$foreignHistory = Invoke-RestMethod `
    -Uri "$baseUrl/api/orders" `
    -Method GET `
    -Headers $userB

Assert-Test "Foreign user order history is empty" `
    ($foreignHistory.summary.totalOrders -eq 0)

# ========================================
# HIGH VALUE ORDER
# ========================================

Write-Host ""
Write-Host "SECTION 3: HIGH VALUE ORDER" `
    -ForegroundColor Cyan

$highCart = Invoke-McpTool `
    -Headers $userC `
    -ToolName "add_to_cart" `
    -ToolArgs @{
        dishId = "D2118"
        quantity = 8

        constraints = @{
            budget = 3000
            allergens = @("peanut")
        }
    }

Assert-Test "High value cart created" `
    (Test-McpSuccess $highCart)

Assert-Test "High value cart equals 2176 INR" `
    ($highCart.result.structuredContent.cart.total -eq 2176)

$highPreview = Invoke-McpTool `
    -Headers $userC `
    -ToolName "preview_order"

Assert-Test "High value preview generated" `
    (Test-McpSuccess $highPreview)

if (-not (Test-McpSuccess $highPreview)) {
    throw "High value preview failed"
}

$highData = $highPreview.result.structuredContent

Assert-Test "Additional confirmation required" `
    ($highData.requiresAdditionalConfirmation -eq $true)

$firstToken = $highData.confirmationId

# Attempt to bypass second confirmation

$bypass = Invoke-McpTool `
    -Headers $userC `
    -ToolName "place_order" `
    -ToolArgs @{
        confirmationId = $firstToken
        approved = $true
        action = "place"
    }

Assert-Test "Double confirmation bypass rejected" `
    (Test-McpError $bypass)

# First simulated approval

$confirmed = Invoke-McpTool `
    -Headers $userC `
    -ToolName "place_order" `
    -ToolArgs @{
        confirmationId = $firstToken
        approved = $true
        action = "confirm_high_value"
    }

Assert-Test "First high value approval succeeds" `
    (Test-McpSuccess $confirmed)

if (-not (Test-McpSuccess $confirmed)) {
    $confirmed | ConvertTo-Json -Depth 15
    throw "High value confirmation failed"
}

$confirmedData = $confirmed.result.structuredContent
$secondToken = $confirmedData.confirmationId

Assert-Test "Confirmation advances to stage 2" `
    ($confirmedData.stage -eq 2)

Assert-Test "Confirmation token rotated" `
    ($firstToken -ne $secondToken)

Assert-Test "First approval does not place order" `
    ($confirmedData.orderPlaced -eq $false)

Assert-Test "Second consent is still required" `
    ($confirmedData.requiresUserConsent -eq $true)

$beforeFinal = Invoke-RestMethod `
    -Uri "$baseUrl/api/orders" `
    -Method GET `
    -Headers $userC

Assert-Test "No order before final approval" `
    ($beforeFinal.summary.totalOrders -eq 0)

$oldReplay = Invoke-McpTool `
    -Headers $userC `
    -ToolName "place_order" `
    -ToolArgs @{
        confirmationId = $firstToken
        approved = $true
        action = "confirm_high_value"
    }

Assert-Test "First stage token replay rejected" `
    (Test-McpError $oldReplay)

# Second simulated approval

$final = Invoke-McpTool `
    -Headers $userC `
    -ToolName "place_order" `
    -ToolArgs @{
        confirmationId = $secondToken
        approved = $true
        action = "place"
    }

Assert-Test "Final high value placement succeeds" `
    (Test-McpSuccess $final)

Assert-Test "High value order placed" `
    ($final.result.structuredContent.orderPlaced -eq $true)

Assert-Test "Final order total equals 2176" `
    ($final.result.structuredContent.total -eq 2176)

$finalReplay = Invoke-McpTool `
    -Headers $userC `
    -ToolName "place_order" `
    -ToolArgs @{
        confirmationId = $secondToken
        approved = $true
        action = "place"
    }

Assert-Test "Final confirmation replay rejected" `
    (Test-McpError $finalReplay)

$finalHistory = Invoke-RestMethod `
    -Uri "$baseUrl/api/orders" `
    -Method GET `
    -Headers $userC

Assert-Test "Exactly one high value order created" `
    ($finalHistory.summary.totalOrders -eq 1)

# ========================================
# SUMMARY
# ========================================

Write-Host ""
Write-Host "===================================="
Write-Host "MCP ORDER TEST SUMMARY"
Write-Host "===================================="

Write-Host "Passed: $script:passed" `
    -ForegroundColor Green

Write-Host "Failed: $script:failed" `
    -ForegroundColor Red

Write-Host "Total: $($script:passed + $script:failed)"

if ($script:failed -gt 0) {
    exit 1
}

Write-Host "ALL MCP ORDER TESTS PASSED" `
    -ForegroundColor Green

exit 0
