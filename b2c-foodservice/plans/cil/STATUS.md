<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED. -->

# Status of the CIL migration

Developers set `In progress` and `Ready for review`; only the lead sets `Done`. Update the row in the same commit as the last task of a session.

| ID | Workstream | Developer | State | Notes |
| --- | --- | --- | --- | --- |
| X0 | Foundations | Dev 1 | Ready for review | Contracts merged for Dev 2, 3 and 4. `patchPresentment` now returns the new session (PATCH gives a new token), fixture key has an optional `market`. See `evidence/X0/README.md`. Browser recipe step 1 waits for X1 |
| X1 | Session companion | Dev 1 | Ready for review | Cookie malva-cil, upkeep in proxy, hooks in login, register, logout, market. Refresh gives a new 2-day token (e12). See evidence/X1/README.md |
| X2 | Catalog | Dev 2 | Ready for review | Listing, count, product page (pods, coffee, machine) and related strips switch behind `catalog`; tree and scan stay as decided. Live slug and price parity passes for 4 brand x market pairs. Open: mock fixtures, ctId parity and browser recipe wait for OA-X-c; Q-X-18, Q-X-19. See evidence/X2/README.md |
| X3 | Extension subgraph | Dev 3 | Pushed to CIL (revision 2), smoke all OK | `cil-extensions/`, 34 tests |
| X4 | Saved items | Dev 4 | Ready for review | Live check with a demo customer passed (save, repeat save, wrong-product SKU 422, read with cards, ids view, remove). Evidence in `plans/evidence/X4/README.md` |
| X5 | Profile and password | Dev 4 | Ready for review | Live check with a throwaway customer passed. Evidence in `plans/evidence/X5/README.md` |
| X6 | Stores and availability | Dev 3 | Ready for review | Live parity identical with the switch off and on. Browser screenshots not taken. Evidence in `plans/evidence/X6/README.md` |
| X7 | Reviews and subscription reads | Dev 4 | Ready for review | Live parity identical with the switches off and on. Browser screenshots not taken. Evidence in `plans/evidence/X7/README.md` |
| X8 | Rollout and cleanup | Dev 1 + all | Ready for review | Parity (one runner, all equal; free-text search is broader, Q-X-20), drills (CIL unreachable, tampered cookie), timing within the 1.3x budget (search p95 about 1.2x), removal candidates and signature test, docs, switch order. NOT run: branch deploy check, full browser journeys at 375 and 1440 px, Stripe checkout (need the owner's Netlify variables and a browser) |
| X9 | Conditional | lead | Gated | No task may start before its gate is open |

## Environment

| Item | State (2026-12-01) |
| --- | --- |
| Project `spec-test-b2c-food` enrolled in CIL | Yes (2026-11-17) |
| Core schema fetched | Yes, `experiments/cil/core-schema.graphql` (5,684 lines). X0-03 copies it to `storefront/cil/schema/core.graphql` |
| CIL extension bundle in the project | None from us. The experiments pushed nothing |
| CIL HTTP allowlist | Empty (the experiment's hosts were removed) |
| CIL field-visibility rules | 0 |
| Checkout routing rule | None (`beginPayment` answers `CHECKOUT_NOT_CONFIGURED`) |
| Brand Stores `mcf-brand-*` | Created (X2-00): `mcf-brand-malva-coffee`, `mcf-brand-malva-drinks` |
| Extension API client (read-only) | Not created (OA-X-a) |
| Domain switches in any deploy | All off |
