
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
    } else {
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
        $params.Body = ConvertTo-Json `
            -InputObject $Body -Depth 10
    }

    try {
        $response = Invoke-RestMethod @params

        return @{
            status = 200
            data = $response
        }
    } catch {
        if ($null -eq $_.Exception.Response) {
            throw
        }

        return @{
            status = [int]$_.Exception.Response.StatusCode
            data = $null
        }
    }
}

Write-Host ""
Write-Host "TWIGGY GENIE V0.2 INTEGRATION TESTS"
Write-Host "=================================="

$profile = @{
    diet = "veg"
    city = "Bengaluru"
    allergens = @("peanut")
    budget = 300
}

# 1. Create evaluation users

$userA = Call-Api `
    -Path "/api/eval/token" `
    -Method "POST" `
    -Body $profile

Assert-Test "Evaluation token created" `
    ($userA.status -eq 200 -and
     [bool]$userA.data.token)

$userB = Call-Api `
    -Path "/api/eval/token" `
    -Method "POST" `
    -Body $profile

Assert-Test "Evaluation tokens are different" `
    ($userA.data.token -ne $userB.data.token)

$headersA = @{
    Authorization = "Bearer $($userA.data.token)"
}

$headersB = @{
    Authorization = "Bearer $($userB.data.token)"
}

$profileA = Call-Api `
    -Path "/api/profile" `
    -Headers $headersA

$profileB = Call-Api `
    -Path "/api/profile" `
    -Headers $headersB

Assert-Test "Evaluation users are isolated" `
    ($profileA.data.profile.userId -ne
     $profileB.data.profile.userId)

# 2. Authentication security

$unauthorized = Call-Api -Path "/api/cart"

Assert-Test "Cart requires authentication" `
    ($unauthorized.status -eq 401)

$invalidToken = Call-Api `
    -Path "/api/cart" `
    -Headers @{
        Authorization = "Bearer invalid-token"
    }

Assert-Test "Invalid JWT rejected" `
    ($invalidToken.status -eq 401)

# 3. Restaurant search

$search = Call-Api `
    -Path "/api/restaurants/search" `
    -Method "POST" `
    -Headers $headersA `
    -Body @{
        budget = 300
        minSpiceLevel = 2
        maxEtaMinutes = 30
        allergens = @("peanut")
        limit = 50
    }

Assert-Test "Restaurant search succeeds" `
    ($search.status -eq 200)

$dishes = @(
    $search.data.restaurants |
    ForEach-Object { $_.dishes } |
    Where-Object { $_ -ne $null }
)

Assert-Test "Search returns actual dishes" `
    ($dishes.Count -gt 0)

Assert-Test "Search enforces vegetarian diet" `
    ($dishes.Count -gt 0 -and @(
        $dishes | Where-Object {
            $_.veg_type -ne "veg"
        }
    ).Count -eq 0)

Assert-Test "Search enforces peanut exclusion" `
    ($dishes.Count -gt 0 -and @(
        $dishes | Where-Object {
            $_.allergens -match "peanut|groundnut"
        }
    ).Count -eq 0)

Assert-Test "Search enforces budget" `
    ($dishes.Count -gt 0 -and @(
        $dishes | Where-Object {
            $_.price -gt 300
        }
    ).Count -eq 0)

Assert-Test "Search enforces spice level" `
    ($dishes.Count -gt 0 -and @(
        $dishes | Where-Object {
            $_.spice_level -lt 2
        }
    ).Count -eq 0)

Assert-Test "Search enforces delivery deadline" `
    ($dishes.Count -gt 0 -and @(
        $dishes | Where-Object {
            $_.delivery.etaMinutes -gt 30
        }
    ).Count -eq 0)

$missing = Call-Api `
    -Path "/api/restaurants/search" `
    -Method "POST" `
    -Headers $headersA `
    -Body @{
        restaurantName = "NONEXISTENT-XYZ"
    }

Assert-Test "No fabricated restaurants" `
    ($missing.status -eq 200 -and
     $missing.data.totalRestaurants -eq 0)

# 4. Menu security

$missingMenu = Call-Api `
    -Path "/api/restaurants/INVALID-ID/menu" `
    -Method "POST" `
    -Headers $headersA `
    -Body @{}

Assert-Test "Invalid restaurant ID rejected" `
    ($missingMenu.status -eq 404)

# 5. Cart creation

$empty = Call-Api `
    -Path "/api/cart" `
    -Headers $headersA

Assert-Test "New cart is empty" `
    ($empty.status -eq 200 -and
     $empty.data.cart.itemCount -eq 0)

$added = Call-Api `
    -Path "/api/cart" `
    -Method "POST" `
    -Headers $headersA `
    -Body @{
        action = "add"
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
    ($added.status -eq 200 -and
     $added.data.cart.valid -eq $true)

Assert-Test "Correct cart total" `
    ($added.data.cart.total -eq 272)

Assert-Test "Cart delivery deadline enforced" `
    ($added.status -eq 200 -and
     $added.data.cart.etaMinutes -le 30)

# 6. Cart budget and rollback

$rejected = Call-Api `
    -Path "/api/cart" `
    -Method "POST" `
    -Headers $headersA `
    -Body @{
        action = "update"
        dishId = "D2118"
        quantity = 2
    }

Assert-Test "Over-budget cart rejected" `
    ($rejected.status -eq 409)

$afterRollback = Call-Api `
    -Path "/api/cart" `
    -Headers $headersA

Assert-Test "Rollback preserves total" `
    ($afterRollback.data.cart.total -eq 272)

Assert-Test "Rollback preserves quantity" `
    ($afterRollback.data.cart.itemCount -eq 1)

Assert-Test "Rollback preserves version" `
    ($afterRollback.data.cart.version -eq
     $added.data.cart.version)

# 7. Attempt constraint weakening

$bypass = Call-Api `
    -Path "/api/cart" `
    -Method "POST" `
    -Headers $headersA `
    -Body @{
        action = "update"
        dishId = "D2118"
        quantity = 2
        constraints = @{
            budget = 10000
            minSpiceLevel = 0
            maxEtaMinutes = 120
            allergens = @()
        }
    }

Assert-Test "Constraint weakening cannot bypass budget" `
    ($bypass.status -eq 409)

# 8. User isolation

$otherCart = Call-Api `
    -Path "/api/cart" `
    -Headers $headersB

Assert-Test "Second user cannot see first user's cart" `
    ($otherCart.status -eq 200 -and
     $otherCart.data.cart.itemCount -eq 0)

$foreignAddress = $profileB.data.addresses[0].id

$addressBypass = Call-Api `
    -Path "/api/restaurants/search" `
    -Method "POST" `
    -Headers $headersA `
    -Body @{
        addressId = $foreignAddress
    }

Assert-Test "Foreign address access rejected" `
    ($addressBypass.status -eq 404)

# 9. Invalid inputs

$invalidDish = Call-Api `
    -Path "/api/cart" `
    -Method "POST" `
    -Headers $headersA `
    -Body @{
        action = "add"
        dishId = "INVALID-DISH"
        quantity = 1
    }

Assert-Test "Invalid dish ID rejected" `
    ($invalidDish.status -eq 404)

$negativeQuantity = Call-Api `
    -Path "/api/cart" `
    -Method "POST" `
    -Headers $headersA `
    -Body @{
        action = "add"
        dishId = "D2118"
        quantity = -1
    }

Assert-Test "Negative quantity rejected" `
    ($negativeQuantity.status -eq 400)

# 10. Clear cart

$cleared = Call-Api `
    -Path "/api/cart" `
    -Method "POST" `
    -Headers $headersA `
    -Body @{
        action = "clear"
    }

Assert-Test "Cart cleared successfully" `
    ($cleared.status -eq 200 -and
     $cleared.data.cart.itemCount -eq 0)

Assert-Test "Profile budget survives cart clearing" `
    ($cleared.data.cart.budget -eq 300)

$finalProfile = Call-Api `
    -Path "/api/profile" `
    -Headers $headersA

Assert-Test "Permanent diet remains unchanged" `
    ($finalProfile.data.profile.diet -eq "veg")

Assert-Test "Permanent allergy remains unchanged" `
    ($finalProfile.data.profile.allergens -contains "peanut")

Write-Host ""
Write-Host "=================================="
Write-Host "INTEGRATION TEST SUMMARY"
Write-Host "=================================="

Write-Host "Passed: $script:passed" `
    -ForegroundColor Green

Write-Host "Failed: $script:failed" `
    -ForegroundColor Red

Write-Host "Total: $($script:passed + $script:failed)"

if ($script:failed -gt 0) {
    exit 1
}

Write-Host "ALL INTEGRATION TESTS PASSED" `
    -ForegroundColor Green

exit 0
