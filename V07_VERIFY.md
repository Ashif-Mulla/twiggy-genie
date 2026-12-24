# V0.7 production hardening candidate

Live baseline: https://twiggy-genie-drab-ten.vercel.app (V0.6 commit 2ea52e7).
MCP endpoint: https://twiggy-genie-drab-ten.vercel.app/mcp (Bearer JWT, Streamable HTTP).

Baseline evidence reported by developer: 236 unit tests, 16 targeted checks, 38 production MCP order checks, all eight tools manually exercised in Inspector. These are not new V0.7 results.

## Changes
- PostgreSQL atomic shared Gemini pacing using existing RateLimit table; no migration or new dependency. Six-second admission interval; shared cooldown after provider 429. Set GEMINI_QUOTA_SCOPE to the same non-secret identifier for deployments sharing a Google quota project AND database. Default hashes API key. Different databases do not coordinate. No daily/token quota guarantee, fairness guarantee, or guarantee against provider 429. In-flight calls cannot be recalled. Database failure fails closed.
- Explicit external MCP cart constraint instructions. Searches remain read-only. Clients must pass original constraints on cart mutations; profile restrictions always apply. Example add_to_cart input: `{"dishId":"D2114","quantity":1,"constraints":{"budget":300,"minSpiceLevel":3,"maxEtaMinutes":30,"allergens":["peanut"]}}`. Use expectedVersion from view_cart for optimistic concurrency; do not blindly retry add. Order confirmation replay protection is existing behavior, not general request-ID idempotency.

## Verify locally
Stop dev server; confirm .env points to simulated test DB. Run `npm run generate`, `node --import tsx scripts/v07-quota-integration.ts`, then `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v05-verify.ps1`. Review results before committing. The quota test creates and removes only a random test key. Existing verification creates simulated users/orders.

## Deployment
Vercel Next.js preset, npm ci, npm run build. Set DATABASE_URL, DIRECT_URL, JWT_SECRET, GEMINI_API_KEY, GEMINI_MODEL as server-only production environment variables. Optional GEMINI_QUOTA_SCOPE as above. Do not publish secrets or raw logs. Use a separate production/demo database from development where possible; migrate and seed the intended database before switching. Verify homepage and /genie 200, unauthenticated /mcp and /api/cart 401, then run the production MCP order regression in a child PowerShell process. Review logs before publishing. Test one live AI conversation after deployment.

## Outstanding limitations
Inspector interoperability is not proof of ChatGPT/Claude compatibility. OAuth discovery/authorization not implemented. Inspector schema warning text not supplied; no speculative schema change. Public evaluator token endpoint is intentional in current design; abuse risk and exact competition requirements need review. Production database isolation and secret scopes not independently verified. No full security audit. No general mutation request-ID deduplication. Original competition brief not supplied with this archive. Candidate not executed in this environment; local and remote verification required.
