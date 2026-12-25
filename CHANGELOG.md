# Development log
21 December 2026 • V0.1 local candidate. Added database schema, migration, validated seed and responsive read-only menus. Corrected the initial 1–5 spice assumption to 0–5. Awaiting hosted setup and review.

## V0.5 final release candidate
- Add deterministic explicit single-dish portion processing through authenticated MCP, including optimistic cart version protection and verification before an approval card.
- Retain confirmation-only order placement and diet, allergen, budget and delivery guards.
- Strip untrusted restaurant descriptions from model traces and avoid unsupported dietary guarantees.
- Measure returned Gemini token usage; add quantity assertion and targeted regression runner.
- Record the prior full-run human-style assessment separately from automated results. Live targeted verification remains the release gate.

## 0.8.0 — Shopping experience bug fixes
- Fresh authenticated shopping session and cart reset.
- Flexible explicit manual cart edits; strict evaluation defaults and allergy/availability/consent checks retained.
- Current-prompt dietary and budget filters, grounded Add + food cards, grouped diet labels, private tool traces, responsive mobile cart.
- Regression, database and local HTTP/browser smoke tests.
