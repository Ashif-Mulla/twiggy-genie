# Twiggy Genie • design record

Only the catalogue and schema are in scope for 0.1. Everything below describing ordering is a contract for review.

```mermaid
flowchart TD
 UI[Genie browser] --> A[Server agent and MCP client]
 A --> M[POST /mcp]
 X[External MCP client] --> M
 M --> B[Verify token and validate arguments]
 R[Commerce REST handlers] --> B
 B --> S[Commerce service and policy checks]
 S --> P[Prisma and pooled Neon]
 P --> E[Redacted evaluation evidence]
```

## Responsibilities and build sequence

Each row is a release gate. Use the December 2026 IST calendar. Review each diff, run checks and get approval before pushing and starting another version. Never manufacture a development day.

|Day|Version and scoring area|Implementation and evidence|
|---|---|---|
|21|0.1 foundation|Inspect archive, schema, migrate and seed twice, read-only UI, check private settings and create empty public repo.|
|22|0.2 auth/data 10 + commerce 15|app/api/auth register/login/logout, profile and addresses, eval token, restaurants, menus and cart CRUD. Test isolation, filters, ETA, allergy aliases and line totals.|
|23|0.3 MCP 20 + guardrails 15|app/mcp/route.ts with official SDK, order preview/place/history/track/cancel REST adapters, shared services, transaction races, actual remote client and discovery.|
|24|0.4 agent 20|app/api/chat, AI SDK with Gemini, bounded steps, streaming traces, chat history, left navigation, central cards and right cart with approval UI. Test ambiguous edits and malicious content.|
|25|0.5 evals 10|Run 40 isolated scenarios (minimum 25), adversarial and Playwright tests, deploy to Vercel and check production.|
|26|0.9 engineering 10 across all days|Incognito and mobile checks, documentation and interview rehearsal. Only after mandatory tests consider Hinglish, speech input/output, memory, time preferences, shared links and weather in that order.|
|27|1.0 submission|Retest production and all contracts, check at least five genuine development days, public repo, release tag, three-line submission before 23:59 IST. Monitor through Jan 31, 2027.|

Proposed modules under src/ are auth, agent, mcp, commerce, policy and db. Keep evals/ outside runtime imports. REST routes translate HTTP to the same typed services. MCP standardizes discovery and invocation for different clients. REST clients need prior knowledge of specific URLs and payloads.

## Database plan

```mermaid
erDiagram
 User ||--o| UserProfile : configures
 User ||--o{ Address : owns
 User ||--o| Cart : edits
 Cart ||--o{ CartItem : holds
 Restaurant ||--o{ Dish : offers
 Dish ||--o{ CartItem : identifies
 User ||--o{ OrderConfirmation : authorizes
 User ||--o{ Order : places
 OrderConfirmation ||--o| Order : permits
 Order ||--|{ OrderItem : snapshots
 Order ||--|{ OrderStatusEvent : records
 User ||--o{ ChatSession : starts
 ChatSession ||--o{ ChatMessage : contains
 ChatSession ||--o{ ToolCallLog : audits
 User ||--o{ PreferenceMemory : remembers
```

See prisma/schema.prisma for exact keys. Keep immutable item prices and delivery details in the order. Store only redacted tool evidence. Use an owner predicate on every private query, including nested joins. Never accept userId from a tool. Restrict profile and budget changes to authenticated user actions.

## Contracts for later versions

POST /api/eval/token is unauthenticated, rate limited by a shared store with room for evaluation bursts. Validate diet, known allergens, city, optional positive INR budget. Each success creates an isolated account without password and returns only {"token":"..."}. Default lat/lng will be mean restaurant coordinates per city rounded to five decimals. Register with bcrypt, issue short-lived signed JWTs, validate issuer, audience, expiry, signature and revocation version. Use secure HttpOnly SameSite cookies with origin checks for web mutations. MCP uses Authorization Bearer on every call. Never log headers or raw tokens.

All eight tools use strict Zod objects and typed structuredContent. Reject unknown fields. Money is integer INR. R and D mean original IDs matching R plus three digits and D plus four digits. UUIDs identify orders. Errors carry code, message and retryable. Filters include optional city, cuisine, query, diet, jainFriendly, allergens[], maxPrice, budget, minRestaurantRating, minDishRating, spiceMin, spiceMax, maxEtaMinutes, openOnly and cursor. Ratings 0–5, spice 0–5. Enforce profile constraints even when omitted. Page results.

|Tool|Input|Success output|
|---|---|---|
|search_restaurants|Filters|restaurants[] with id R, name, city, cuisine, rating, is_open, matching dish IDs and minimum ETA, nextCursor?|
|get_menu|restaurant_id R plus Filters|restaurant_id, dishes[] with id D, name, price, veg_type, jain_friendly, allergens, rating, spice_level, prep_minutes, etaMinutes and nextCursor?|
|add_to_cart|dish_id D, quantity integer 0–99, mode add/set/remove, requestId string, constraints? Filters|Cart|
|view_cart|empty object|Cart|
|preview_order|constraints? Filters|Cart plus confirmation_id string, expiresAt ISO, additionalApproval boolean|
|place_order|confirmation_id string, stage initial/final, requestId string|Order or secondApprovalRequired with fresh confirmation_id and expiry|
|track_order|order_id UUID|Order with chronological events|
|cancel_order|order_id UUID, requestId string|Order with final status or cancellation policy error|

Cart includes version, restaurant_id or null, lines of dish_id/name/unitPrice/quantity, total, effectiveBudget and etaMinutes. Order includes order_id, immutable cart snapshot, status, placedAt, etaAt and events of status and ISO timestamp. Deduplicate writes by owner, operation and requestId with payload comparison. Set zero removes a line. Ambiguous edits require a focused question.

## Rules and approval

Intersect diet sets (veg only, Jain veg plus flag, eggetarian veg/egg, nonveg all). Union profile and request exclusions, normalize peanuts, tree nuts and prawns to peanut, tree_nut and shellfish. Reject unknown safety terms pending clarification. Check on discovery, edits, preview and final write. Use the lower budget and total all quantities, no simulated fees. “Under” is strict. No auto-increases. Keep request constraints in the cart. Never expose raw descriptions to the model. Treat other strings as inert and escape browser output. Never assert medical safety.

Assume one open restaurant per cart, same city, parallel prep, Earth radius 6371 km. ETA in minutes is max prep plus ceil(60 × Haversine km / 25). Use is_open as authoritative for this simulation. Never silently replace an unavailable dish.

```mermaid
sequenceDiagram
 participant U as User
 participant G as Genie
 participant S as Commerce
 participant D as PostgreSQL
 G->>S: Preview via MCP
 S->>D: Validate and store token digest and snapshot
 S-->>U: Show total, address, items and expiry
 U->>G: Approve displayed snapshot
 G->>S: Place with bound token
 opt Total above ₹2000
 S-->>U: Require a separate approval
 U->>G: Approve again
 G->>S: Submit second single-use token
 end
 S->>D: Recheck, consume, insert order and clear cart atomically
 S-->>G: Order receipt
```

Generate 32 random bytes per token, expire after five minutes. Bind owner, stage, cart revision, sorted lines and prices, profile revision, address, constraints and total. Reject expired, consumed, changed or foreign tokens even after an edit is undone. Use serializable transactions with conditional consume, unique order reference and bounded retries. First high-value approval consumes the first token and only issues a second. Require a trusted click event in Genie, outside model control. External clients must collect approval themselves. A bearer plus token cannot prove a human clicked.

```mermaid
flowchart TD
 PLACED --> ACCEPTED --> PREPARING --> OUT_FOR_DELIVERY --> DELIVERED
 PLACED --> CANCELLED
 ACCEPTED --> CANCELLED
```

Derive milestones at 0, 5%, 15%, prep completion and ETA of persisted timeline (cap acceptance/preparation before dispatch). Cancel only before preparing under lock. Materialize due events idempotently. Stream short SSE windows, resume with polling. No persistent process.

## Deployment risks

Use Node 24 and stateless Streamable HTTP, per-request transport, no sticky sessions. Verify initialization, tools/list and calls using an SDK client on a public preview without Vercel login interception. Check protocol negotiation across SDK versions. Limit model loops to six steps, paginate menus, cap traces, abort before function deadline and propagate disconnects. Keep chat state in Postgres. Use pooled runtime connections, direct migrations once per environment, isolated preview branches, no automatic production reseeding. Check current function duration, payload limits, Neon wake latency and compute hours, model request/token quotas and billing before release. Free plans cannot guarantee uptime. Never expose server keys via NEXT_PUBLIC. Test failure recovery without retrying a purchase blindly.

References checked for platform support, not a deployed integration: https://vercel.com/docs/functions and https://vercel.com/docs/mcp/build/vercel-functions

## V0.5 deterministic portion routing and evaluation

For a new chat containing a narrow explicit single-dish portion request, the Genie route invokes the authenticated MCP tool boundary without consulting Gemini: view cart, search by actual dish name, add exact quantity with the observed cart version, verify the returned cart, and preview. The cart transaction checks the expected version before mutation and retains its own serializable safety validation; the preview is emitted only if its version and items match the intended cart. Existing cart contents require clarification. The general Gemini loop remains available for other intents. Neither path places orders. The model-facing projection strips descriptions, confirmation secrets and coordinates; raw source descriptions remain in PostgreSQL. Provider token metadata is reported separately from message content and is not used for pricing estimates.
