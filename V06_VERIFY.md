# V0.6 local verification

Run lint, typecheck, unit tests and production build before starting the development server. Use a test database only. Do not upgrade Prisma as part of this update.

## Browser acceptance checklist

- Browse all six cities, expand a menu, check closed restaurants are labelled.
- Register a test account, sign out and sign in again. Check the profile is restored.
- Save two labelled addresses with distinct coordinates in the same city. Select the second address; verify the cart and order preview show its coordinates. Search for food and verify ETA uses that address. Select another address and ensure the old preview is dismissed. An address belonging to another account must be rejected by the authenticated cart endpoint.
- Request a meal, add a recommended dish, increase/decrease quantity, remove it and verify totals. Test allergy, diet and budget restrictions; direct Add must not bypass the server checks.
- Preview a valid order and explicitly approve; test the extra approval for high-value orders. Track the order, refresh the timeline and test cancellation before dispatch.
- At 390px, 768px and desktop widths check navigation, cart, profile, chat and checkout; check keyboard focus and disabled controls.
- Run the V0.5 targeted verification again to detect backend regressions. Do not publish raw evaluation logs without reviewing them.

Address selection is cart-scoped and resets when the cart is cleared or checked out. The timeline refreshes on demand, not automatically. Cuisine illustrations are generic icons, not restaurant photos. No real payments or delivery are enabled.
