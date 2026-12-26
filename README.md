# Twiggy Genie • 0.1

Explore the India AI Open catalogue by city. This version is read-only. The eventual goal is ordering through an AI assistant over MCP. No public deployment, login, demo account, evaluation token, cart, MCP service or model yet. See ARCHITECTURE.md for proposed tool schemas, security and schedule, EVAL_REPORT.md for the intent review and AI_USAGE.md for assistance disclosures.

## 1 • Windows setup

Use Node.js 24, npm, Git, GitHub CLI, VS Code and PowerShell. Extract the project ZIP and open the folder containing package.json in VS Code. Keep the original dataset ZIP in Downloads. If needed use [the competition source](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip). Its README gives no explicit redistribution license. Keep the archive outside Git.

```powershell
git init -b main
git status
node --version
npm ci
$archive = "$HOME\Downloads\1797832421911-twiggy_genie_v1.zip"
if ((Get-FileHash $archive -Algorithm SHA256).Hash -ne "c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f") { throw "Unexpected archive" }
Expand-Archive -LiteralPath $archive -DestinationPath .\data
npm run auditdata
npm run generate
npm test
```

Expect 120 restaurants, 3,000 dishes and 9 closed. Source files must be directly inside data/twiggy_genie_v1/. A hash error means the file bytes differ. Re-extract the original into a clean directory. Avoid opening and resaving JSON in an editor. If PowerShell blocks npm.ps1, use npm.cmd and npx.cmd.

## 2 • Connect a clean Neon database

Create a project at https://console.neon.tech and select a development branch. Use Connect to copy the pooled URI into DATABASE_URL and the direct URI into DIRECT_URL for the same database and branch. Keep TLS settings. Enter both only in the local .env editor opened below. Never send them in chat. Local PostgreSQL also works with the same URI for both fields.

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
code --wait .env
npm run migrate
npm run seed
npm run seed
npm run lint
npm run typecheck
npm run build
npm start
```

Expect one migration on a new database. The first seed inserts 120 and 3000, the next inserts 0 and 0. Both verify 3120. Visit http://localhost:3000 and expand a menu. Use npm run dev during editing. Stop the server with Ctrl+C. For P1001 check the host, branch and network. Missing tables usually mean the two URLs target different databases or migrate was skipped. A seed mismatch rolls back the transaction. Inspect existing rows and use a clean development branch instead of wiping data.

## 3 • Public repository and review

Create the empty repository only after 21 December 2026 00:00 IST. Run from the project root. Sign in through the browser on your machine. Verify the correct personal account first. If the repository already exists, verify its creation time and ownership before connecting it. Avoid generating a remote README.

```powershell
gh auth login --web
gh auth status
gh repo create twiggy-genie --public --source=. --remote=origin
gh repo view --json url,createdAt,visibility
git status --short
git add .
git diff --cached --check
git diff --cached --stat
git diff --cached
git ls-files -- .env data node_modules .next
git grep --cached -IlE 'postgres(ql)?://[^ ]+@|(github_pat_|ghp_)[a-zA-Z0-9]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----'
```

The last two commands should list no files. Check the full diff for any secret. The empty repo command does not push source. Once checks pass locally, record your actual work.

```powershell
git commit -m "feat: initialize Twiggy Genie architecture and dataset seeding"
git tag -a v0.1.0 -m "Catalogue foundation"
```

Only after explicit push approval run the following.

```powershell
git push -u origin main
git push origin v0.1.0
```

Stop before V0.2 for review. Keep genuine development dates. For eventual deployment import the approved repo into Vercel as Next.js, select Node 24, set the pooled server URL separately per environment, migrate and seed the matching branch from a trusted terminal once, build with npm run build and check the preview before promoting. Do not upload the dataset or direct migration credentials to the browser. V0.1 cannot pass the ordering evaluation.

## Interview walkthrough

|File|How it connects and what to explain|
|---|---|
|package.json and package-lock.json|npm ci reproduces dependency resolution. Next App Router renders React, Tailwind styles the page, Lucide provides icons. Defer shadcn controls and AI libraries until their features exist.|
|scripts/catalogue.ts and scripts/audit.ts|Hashes pin the two source files. Zod checks field types and bounds. A map counts dishes per parent in one pass. Why both? A well-formed row can still point at a missing restaurant.|
|prisma/schema.prisma and prisma/migrations/20261221_foundation/migration.sql|The schema describes relations. SQL creates real tables and constraints. A foreign key keeps D0001 attached to a real restaurant. A schema alone cannot enforce user authorization.|
|prisma.config.ts and src/db/client.ts|CLI uses a direct connection. Runtime reuses a small Prisma pg pool per warm process. Avoid a new pool per request.|
|prisma/seed.ts|Insert parents first and skip existing IDs. Compare all fields before committing. Repeating the operation has the same effect as running once. Conflicting rows cause rollback.|
|app/layout.tsx, app/page.tsx and app/globals.css|Server component queries selected public fields only. City links change the URL and details expands without a client state store. Omitting descriptions removes an injection path.|
|tests/catalogue.test.ts and scripts/smoke.mjs|Unit tests corrupt copies in memory. Browser tests exercise the built application. A passing build alone cannot prove the DB connection works.|

## Evaluation Token API

POST /api/eval/token

No existing authentication is required.

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Response:

```json
{
  "token": "JWT_BEARER_TOKEN"
}
```

Each successful request creates a fresh isolated user,
profile, empty cart and delivery address.

Supported diets: veg, jain, eggetarian, nonveg.

Default delivery coordinates use approximate city centres
defined in src/commerce/cities.ts.

Allergen aliases are normalized before storage.

Production rate limiting is pending.

## Delivery ETA Calculation

Twiggy Genie calculates deterministic delivery estimates
using the Haversine geographic distance formula.

Simulation assumptions:

- Earth radius: 6371 km.
- Average delivery speed: 25 km/h.
- Road distance multiplier: 1.3.
- Additional handling time: 3 minutes.
- Travel time is rounded up to the nearest minute.
- Items from the same restaurant are prepared in parallel.
- Multiple quantities are assumed to be prepared in parallel.
- Restaurant preparation time is the maximum item preparation time.
- Multiple restaurants are assumed to dispatch independently.
- Overall cart ETA is the maximum individual delivery ETA.

ETA = preparation time + travel time + handling time.

Delivery deadlines are inclusive.

These estimates are simulated and do not use live traffic,
restaurant workload or delivery partner availability.



## V0.2.0 — Authentication, Safety and Commerce

### Implemented Features

- JWT-based authentication using HS256.
- Secure password hashing using bcrypt.
- User registration, login and logout.
- JWT revocation using token versioning.
- User profiles and delivery addresses.
- Isolated evaluation users through /api/eval/token.
- Deterministic dietary and allergen filtering.
- Budget and spice-level enforcement.
- Haversine-based delivery ETA calculation.
- Intelligent restaurant search.
- Restaurant menu filtering.
- Shopping cart management.
- Persistent cart constraints.
- Serializable database transactions.
- Cart versioning and transaction rollback.
- User and address isolation.

### API Endpoints

| Method | Endpoint |
|---|---|
| POST | /api/auth/register |
| POST | /api/auth/login |
| POST | /api/auth/logout |
| GET | /api/profile |
| PATCH | /api/profile |
| GET | /api/addresses |
| POST | /api/addresses |
| POST | /api/eval/token |
| POST | /api/restaurants/search |
| POST | /api/restaurants/{id}/menu |
| GET | /api/cart |
| POST | /api/cart |

### Verification

- 61 unit tests in the existing test suite.
- 31 integration tests passed.
- Production build successful.
- Search safety checks: zero violations.
- Budget violation rollback verified.
- Invalid restaurant and dish IDs rejected.

### Known Limitations

- Delivery ETA is simulated.
- Cart totals currently include food prices only.
- Allergen filtering relies on dataset declarations.
- Production rate limiting is pending.
- Order confirmation and MCP integration are pending.

### Next Release: V0.3.0

- Secure order confirmation.
- Order placement.
- Order cancellation.
- Order status simulator.
- Order history.


## MCP Order Confirmation

External MCP clients must display the order preview
and obtain explicit human approval before invoking
place_order.

The initial request to order food does not constitute
approval of a specific cart.

### Orders up to INR 2000

1. Call preview_order.
2. Display the exact order summary.
3. Obtain explicit user approval.
4. Call place_order with confirmationId,
   approved=true and action=place.

### Orders above INR 2000

1. Call preview_order.
2. Display the order summary.
3. Obtain first explicit approval.
4. Call place_order with action=confirm_high_value.
5. Receive a new confirmation ID.
6. Obtain second explicit approval.
7. Call place_order with the new confirmation ID
   and action=place.

### Backend guarantees

- Cryptographically random confirmation IDs.
- Five-minute expiration.
- Single-use confirmation tokens.
- User ownership validation.
- Cart and profile revision validation.
- Exact order snapshot validation.
- Transactional order placement.
- Duplicate order prevention.

### Trust boundary

External MCP clients are responsible for obtaining
actual human consent. The approved argument is
a client assertion, not independent proof of consent.

Genie's native interface must enforce approval outside
the LLM tool-calling loop.

All orders and delivery events are simulated.
### V0.5 release-candidate verification

The original catalogue and intents remain immutable. With the development server stopped and .env pointing to a test database, run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v05-verify.ps1
```

This verifies the final fixes against a temporary local production server, not the public deployment. It writes separate targeted evidence in `eval-results-v05-targeted/`. See EVAL_REPORT.md for the original 40-intent review and limitations. For an explicit single-dish request such as "chicken biryani for two" in a fresh chat, Genie now takes a deterministic MCP path rather than letting the model infer quantity from size. All complex requests continue to use Gemini. An existing cart requires clarification, and orders always require the explicit approval controls.

## Production deployment

Live demo: https://twiggy-genie-drab-ten.vercel.app — see [V0.7 verification and deployment notes](V07_VERIFY.md).

## V0.8 shopping experience
Registered Genie web accounts start with an empty cart after each successful login. Manual cart actions use the authenticated shopping endpoint and can exceed optional saved budget/diet preferences; saved allergens, delivery address ownership, city, availability, quantities and explicit order approvals remain checked. The legacy strict commerce/MCP and evaluation paths keep their default constraints. Generic browsing honors current request filters and does not add items automatically. See V08_VERIFY.md for consolidated verification and deployment.

## V0.9
See [V09_SETUP.md](V09_SETUP.md) for the text-only redesigned shopping experience, near-real-time group rooms, contextual recommendations, additive migration, extended MCP tools and verification.

### V0.9 frontend refresh
See [V09_UI_UPDATE.md](V09_UI_UPDATE.md). The unused browser speech interface has been removed; typed English, Hindi and Hinglish still use the existing Genie API. APIs, MCP tools, schema, migrations and dependencies were not changed.
