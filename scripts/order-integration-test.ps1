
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
        Write-Host "[PASS] $Name" -ForegroundColor Green
    }
    else {
        $script:failed++
        Write-Host "[FAIL] $Name" -ForegroundColor Red
    }
}

function Call-Api {
    param(
        [string]$Path,
        [string]$Method = "GET",
        [hashtable]$Headers = @{},
        $Body = $null
    )

    $params = @{
        Uri = "$baseUrl$Path"
        Method = $Method
        Headers = $Headers
        ErrorAction = "Stop"
    }

    if ($null -ne $Body) {
        $params.ContentType = "application/json"
        $params.Body = (
            $Body | ConvertTo-Json -Depth 10
        )
    }

    try {
        $response = Invoke-WebRequest `
            @params -UseBasicParsing

        return @{
            status = [int]$response.StatusCode
            data = (
                $response.Content | ConvertFrom-Json
            )
        }
    }
    catch {
        if ($_.Exception.Response) {
            return @{
                status = [int]$_.Exception.Response.StatusCode
                data = $null
            }
        }

        throw
    }
}

function New-TestUser {
    param([int]$Budget = 300)

    $result = Call-Api `
        -Path "/api/eval/token" `
        -Method POST `
        -Body @{
            diet = "veg"
            city = "Bengaluru"
            allergens = @("peanut")
            budget = $Budget
        }

    if (-not $result.data.token) {
        throw "Failed to create test user"
    }

    return @{
        Authorization = "Bearer $($result.data.token)"
    }
}

function Add-TestDish {
    param(
        [hashtable]$Headers,
        [int]$Quantity = 1
    )

    return Call-Api `
        -Path "/api/cart" `
        -Method POST `
        -Headers $Headers `
        -Body @{
            action = "add"
            dishId = "D2118"
            quantity = $Quantity
        }
}

function New-Preview {
    param([hashtable]$Headers)

    return Call-Api `
        -Path "/api/orders/preview" `
        -Method POST `
        -Headers $Headers
}

function Place-TestOrder {
    param(
        [hashtable]$Headers,
        [string]$Token,
        [bool]$Approved = $true
    )

    return Call-Api `
        -Path "/api/orders/place" `
        -Method POST `
        -Headers $Headers `
        -Body @{
            confirmationId = $Token
            approved = $Approved
        }
}

Write-Host ""
Write-Host "TWIGGY GENIE ORDER SECURITY TESTS"
Write-Host "================================="
Write-Host ""

# 1. Authentication and empty cart

$headersA = New-TestUser
$headersB = New-TestUser

Assert-Test "Independent test users" (
    $headersA.Authorization -ne
    $headersB.Authorization
)

$r = Call-Api `
    -Path "/api/orders"

Assert-Test "Unauthorized history rejected" (
    $r.status -eq 401
)

$r = New-Preview -Headers $headersA

Assert-Test "Empty cart preview rejected" (
    $r.status -eq 409
)

# 2. Standard order preview

$r = Add-TestDish -Headers $headersA

Assert-Test "Valid dish added" (
    $r.status -eq 200
)

Assert-Test "Cart total is 272" (
    $r.data.cart.total -eq 272
)

Assert-Test "Cart satisfies safety constraints" (
    $r.data.cart.valid -eq $true
)

$preview = New-Preview -Headers $headersA
$token = $preview.data.confirmationId

Assert-Test "Order preview generated" (
    $preview.status -eq 200
)

Assert-Test "Confirmation token length is 64" (
    $token.Length -eq 64
)

Assert-Test "Preview does not place order" (
    $preview.data.orderPlaced -eq $false
)

Assert-Test "Standard order needs one approval" (
    $preview.data.requiresAdditionalConfirmation -eq $false
)

# 3. Consent and ownership

$r = Place-TestOrder `
    -Headers $headersA `
    -Token $token `
    -Approved $false

Assert-Test "Order without approval rejected" (
    $r.status -eq 400
)

$r = Place-TestOrder `
    -Headers $headersB `
    -Token $token

Assert-Test "Foreign confirmation rejected" (
    $r.status -eq 404
)

$r = Place-TestOrder `
    -Headers $headersA `
    -Token ("0" * 64)

Assert-Test "Unknown confirmation rejected" (
    $r.status -eq 404
)

# 4. Successful atomic placement

$placed = Place-TestOrder `
    -Headers $headersA `
    -Token $token

$orderId = $placed.data.orderId

Assert-Test "Order created with HTTP 201" (
    $placed.status -eq 201
)

Assert-Test "Order placed successfully" (
    $placed.data.orderPlaced -eq $true
)

Assert-Test "Order total matches preview" (
    $placed.data.total -eq 272
)

Assert-Test "Initial status is PLACED" (
    $placed.data.status -eq "PLACED"
)

$r = Place-TestOrder `
    -Headers $headersA `
    -Token $token

Assert-Test "Confirmation replay rejected" (
    $r.status -eq 409
)

$r = Call-Api `
    -Path "/api/cart" `
    -Headers $headersA

Assert-Test "Cart cleared after placement" (
    $r.data.cart.itemCount -eq 0
)

Assert-Test "Permanent budget preserved" (
    $r.data.cart.budget -eq 300
)

# 5. Tracking and history isolation

$r = Call-Api `
    -Path "/api/orders/$orderId" `
    -Headers $headersA

Assert-Test "Owner can track order" (
    $r.status -eq 200
)

$r = Call-Api `
    -Path "/api/orders/$orderId" `
    -Headers $headersB

Assert-Test "Foreign tracking rejected" (
    $r.status -eq 404
)

$r = Call-Api `
    -Path "/api/orders" `
    -Headers $headersA

Assert-Test "Exactly one order created" (
    $r.data.summary.totalOrders -eq 1
)

$r = Call-Api `
    -Path "/api/orders" `
    -Headers $headersB

Assert-Test "Foreign order history isolated" (
    $r.data.summary.totalOrders -eq 0
)

$r = Call-Api `
    -Path "/api/orders?limit=500" `
    -Headers $headersA

Assert-Test "Invalid pagination rejected" (
    $r.status -eq 400
)

# 6. Cancellation security

$r = Call-Api `
    -Path "/api/orders/$orderId/cancel" `
    -Method POST `
    -Headers $headersB

Assert-Test "Foreign cancellation rejected" (
    $r.status -eq 404
)

$r = Call-Api `
    -Path "/api/orders/$orderId/cancel" `
    -Method POST `
    -Headers $headersA

Assert-Test "Owner cancellation successful" (
    $r.status -eq 200
)

Assert-Test "Order status is CANCELLED" (
    $r.data.status -eq "CANCELLED"
)

$r = Call-Api `
    -Path "/api/orders/$orderId/cancel" `
    -Method POST `
    -Headers $headersA

Assert-Test "Duplicate cancellation rejected" (
    $r.status -eq 409
)

$r = Call-Api `
    -Path "/api/orders/$orderId" `
    -Headers $headersA

Assert-Test "Cancelled order is terminal" (
    $r.data.order.isTerminal -eq $true
)

Assert-Test "Cancelled order ETA is zero" (
    $r.data.order.remainingMinutes -eq 0
)

$r = Call-Api `
    -Path "/api/orders?status=CANCELLED" `
    -Headers $headersA

Assert-Test "Cancelled history filter works" (
    $r.data.orders.Count -eq 1
)

# 7. Stale cart confirmation

$headersC = New-TestUser -Budget 1000

$r = Add-TestDish -Headers $headersC

$stalePreview = New-Preview `
    -Headers $headersC

$r = Add-TestDish -Headers $headersC

$r = Place-TestOrder `
    -Headers $headersC `
    -Token $stalePreview.data.confirmationId

Assert-Test "Changed cart invalidates confirmation" (
    $r.status -eq 409
)

$r = Call-Api `
    -Path "/api/cart" `
    -Headers $headersC

Assert-Test "Rejected order preserves cart" (
    $r.data.cart.total -eq 544
)

# 8. Changed profile confirmation

$profilePreview = New-Preview `
    -Headers $headersC

$r = Call-Api `
    -Path "/api/profile" `
    -Method PATCH `
    -Headers $headersC `
    -Body @{
        budget = 900
    }

Assert-Test "Profile update successful" (
    $r.status -eq 200
)

$r = Place-TestOrder `
    -Headers $headersC `
    -Token $profilePreview.data.confirmationId

Assert-Test "Profile change invalidates confirmation" (
    $r.status -eq 409
)

$r = Call-Api `
    -Path "/api/orders" `
    -Headers $headersC

Assert-Test "Stale confirmations created no orders" (
    $r.data.summary.totalOrders -eq 0
)

# 9. High-value order security

$headersD = New-TestUser -Budget 5000

$r = Add-TestDish `
    -Headers $headersD `
    -Quantity 8

Assert-Test "High-value cart total is 2176" (
    $r.data.cart.total -eq 2176
)

$highPreview = New-Preview `
    -Headers $headersD

$firstToken = $highPreview.data.confirmationId

Assert-Test "Additional confirmation required" (
    $highPreview.data.requiresAdditionalConfirmation -eq $true
)

$r = Place-TestOrder `
    -Headers $headersD `
    -Token $firstToken

Assert-Test "High-value bypass rejected" (
    $r.status -eq 409
)

$final = Call-Api `
    -Path "/api/orders/confirm" `
    -Method POST `
    -Headers $headersD `
    -Body @{
        confirmationId = $firstToken
        approved = $true
    }

Assert-Test "Second confirmation generated" (
    $final.status -eq 200
)

Assert-Test "Final confirmation stage is 2" (
    $final.data.stage -eq 2
)

Assert-Test "Confirmation token rotated" (
    $final.data.confirmationId -ne $firstToken
)

Assert-Test "First approval does not place order" (
    $final.data.orderPlaced -eq $false
)

$r = Call-Api `
    -Path "/api/orders/confirm" `
    -Method POST `
    -Headers $headersD `
    -Body @{
        confirmationId = $firstToken
        approved = $true
    }

Assert-Test "First-stage token replay rejected" (
    $r.status -eq 409
)

$r = Place-TestOrder `
    -Headers $headersD `
    -Token $final.data.confirmationId

Assert-Test "Two-stage high-value order succeeds" (
    $r.status -eq 201
)

Assert-Test "High-value order total preserved" (
    $r.data.total -eq 2176
)

$r = Call-Api `
    -Path "/api/orders" `
    -Headers $headersD

Assert-Test "Exactly one high-value order created" (
    $r.data.summary.totalOrders -eq 1
)

# Final summary

Write-Host ""
Write-Host "================================="
Write-Host "ORDER INTEGRATION TEST RESULTS"
Write-Host "================================="

Write-Host "Passed: $script:passed" `
    -ForegroundColor Green

Write-Host "Failed: $script:failed" `
    -ForegroundColor Red

Write-Host "Total: $($script:passed + $script:failed)"

if ($script:failed -gt 0) {
    exit 1
}

Write-Host "ALL ORDER SECURITY TESTS PASSED" `
    -ForegroundColor Green

exit 0
