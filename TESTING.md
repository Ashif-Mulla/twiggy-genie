# V0.1 verification

Run README steps 1–2. With npm start running, use a second PowerShell window in the project.

```powershell
npx playwright install chromium
node scripts/smoke.mjs
```

Expect Passed 390 and Passed 1280. Each checks 20 restaurant cards, expands 25 menu rows, checks a known injection marker is absent, visits Pune and checks viewport overflow. Missing browser executable means install Chromium as above.

Local evidence on 21 December 2026: migration on empty PostgreSQL, seed twice with full value comparison, nine Vitest cases, ESLint, TypeScript, Next production build and two Chromium widths passed. Linux test host used a standalone Chromium binary via CHROMIUM_PATH and loopback binding. Windows and hosted Neon remain unverified.

Release checks still pending: fresh Windows install, Neon seed, public GitHub creation, owner review and authorized push. Later test all diets and aliases, closed and invalid IDs, multiplied totals, expired/foreign/reused confirmations, edit invalidation, concurrent purchases, cross-user queries, hostile outputs, token failures, remote discovery and multi-turn editing.

## V0.3 hardening
Run `npm run lint`, `npm run typecheck`, `npm test`, `npm audit`, `npm run build` and all existing integration scripts. New hardening tests cover aliases, unknown exclusions, cart input modes and catalogue description exclusion. Run `node --import tsx scripts/v03-maintenance.ts` manually to prune expired counters.

## V0.5 final verification

Stop the development server and confirm that .env uses the test Neon database. Use:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v05-verify.ps1
```

The script validates/generates Prisma, runs local QA and catalogue audit, builds production output, starts a temporary loopback-only production server on port 3015, performs targeted live checks, and stops that server. The checks create isolated evaluation users and one simulated order on the test database. Only one targeted case uses Gemini. Keep the original 40-case results intact. Inspect `eval-results-v05-targeted/summary.md` and `results.json` before release; no automatic commit, push or tag is performed.

V0.8: run `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\v08-verify.ps1 -Browser` against a disposable test database only. This verifies unit tests, catalogue integrity, migration status, build, cart regression and authenticated HTTP/mobile interactions. See V08_VERIFY.md.
