<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED. -->

# Workstream X8: Rollout and cleanup

Read first: `../../JUNIOR-GUIDE.md`, `../ARCHITECTURE.md`, `../ROUTE-MAP.md`, `../../E2E-JOURNEYS.md`, `../../DEPLOY-NETLIFY.md`, then this whole file.

## 1. Header

| Field | Value |
| --- | --- |
| ID | X8 |
| Name | Parity suite, end-to-end journeys with switches on and off, failure drills, performance and limits, branch deploy, removal candidates, docs, production switch order |
| Depends on | X0 to X7 `Ready for review` |
| Developer | Dev 1 leads. Dev 2 (catalog), Dev 3 (stores) and Dev 4 (account) each run their part |
| Owner prerequisites | OA-X-d (branch deploy variables), SO-X-a (production switch order) |
| Estimated effort | 4 days each |
| Branch | `cil/x8-rollout` |
| Commit format | `cil-x8: X8-nn <summary>` |

## 2. Goal

Prove that every domain gives the same answers with its switch on and off, and that a broken CIL never breaks the shop. Measure the cost. Hand the owner a safe order for switching domains on in production.

## 3. Tasks

- [ ] **X8-01 One parity runner.** `scripts/cil/parity-all.mjs` runs:
  - `parity-catalog` (X2);
  - the stores checks (X6);
  - a read-only account pass: as a demo customer, `GET /api/shopping-lists`, `GET /api/recurring-orders`, `GET /api/reviews?productId=` for 3 products.

  Each against two dev servers (`CIL_DOMAINS=` on port 3000; all domains on port 3001). Output: one line per check, exit 1 on any difference. Save `plans/evidence/X8/parity-all.txt`.

- [ ] **X8-02 End-to-end journeys.** Run the journeys of `plans/E2E-JOURNEYS.md` that touch a CIL domain with every domain switched on:
  - browse, filter, product page, add to bag (the cart stays, but it must accept SKUs from a CIL-rendered page);
  - save and unsave;
  - sign in, sign out, register;
  - store picker;
  - subscriptions tab;
  - reviews;
  - one full checkout with the Stripe test card.

  Then run them once with every domain off. Record pass or fail per journey in `plans/evidence/X8/journeys.md`. Any failure: a bug in the owning workstream, with a failing test first.

- [ ] **X8-03 Failure drills** (development only).
  1. `CIL_GRAPHQL_URL=http://localhost:9`: every page and route above still works. The log shows `cil_fallback` `cil_error`, and writes answer 503 only for CIL-path writes.
  2. The mock CIL server returning `errors` for every `malva` field: catalog pages still show (the fallback covers it).
  3. `CIL_AUTH_URL` unreachable: sign-in still works, and there is no `malva-cil`.
  4. A tampered `malva-cil` cookie: ignored and deleted.

  Write each drill as a test where possible (route tests with a failing mock), and the rest as evidence.

- [ ] **X8-04 Performance and limits.**
  - Warm both servers. Request 20 times each:
    - `/malva-coffee/en-US/shop`;
    - one category;
    - one product page;
    - `GET /api/search`;
    - `GET /api/channels?country=US`.
  - Record p50 and p95 with the switch off and on, and the number of `cil_call` lines per request.
  - Then fire 50 concurrent `GET /api/search` against the live CIL (one burst, never repeated in a loop) and record any 429 or throttling. That answers the measurable part of Q-X-6.
  - Budget: p95 with CIL on may be at most 1.3 × p95 with it off, per page. Over budget: write `Q-X-<next>` with the numbers. Do not tune by caching shopper data.

- [ ] **X8-05 Branch deploy** (after OA-X-d).
  - On the Netlify branch deploy, run `node scripts/cil/smoke.mjs` (pointed at the live project), then the section 4 recipe on the deployed URL.
  - Confirm that cold starts work: the first request after a deploy mints catalog sessions; the log shows the mint.

- [ ] **X8-06 Removal candidates (no deletion in this plan).**
  - Write `scripts/cil/ct-usage.mjs`, which lists every export of `lib/ct/*.ts` with its importers (excluding tests).
  - Write `plans/cil/REMOVAL-CANDIDATES.md` with the functions that are now only called as a fallback, per domain.
  - **Delete nothing.** The fallbacks are what keeps the shop up when CIL is down (DX-05, DX-12). Deleting them is a later owner decision per domain (SO-X-b). Functions imported by the assistant, the in-store mode or preset bundles are marked "kept: other consumer" (DX-18).
  - Add a test `'no lib/ct export used by the assistant changed signature'`: snapshot the `.d.ts` signatures of those exports with `tsc --declaration --emitDeclarationOnly` into a temp dir, compared against a committed snapshot.

- [ ] **X8-07 Docs.**
  - Final `storefront/AGENTS.md` section "CIL (workstreams X)": files, switches, fallbacks, how to run the mock, how to record fixtures, how to run parity.
  - `../ROUTE-MAP.md` matches what was built.
  - In `docs/cil-vs-nextjs-apis.md`, add one line under "Recommended next step" pointing to `plans/cil/` and its status.

- [ ] **X8-08 Production switch order** (for SO-X-a). Propose this order, one domain per deploy, each after a day without a `cil_fallback` spike on the branch deploy:
  1. `catalog`
  2. `stores`
  3. `reviews`
  4. `subscriptions`
  5. `session`
  6. `lists`
  7. `account`

  `session` must be on before `lists`, `account` and `subscriptions` can use CIL. Until then they fall back.

  The rollback for any domain is removing it from `CIL_DOMAINS` and redeploying. Write the order, the checks and the rollback into `TODO-MANUAL-TESTING.md` SO-X-a.

## 4. Browser recipe

The X2, X4, X5, X6 and X7 recipes, run once more in one sitting on the branch deploy with every domain on, at 375 px and 1440 px, plus `APP_MODE=instore` browse and scan. The console shows no errors and the network no failed requests. Evidence goes in `plans/evidence/X8/`.

## 5. Definition of done

- X8-01 to X8-08 ticked; parity output all equal; every journey passes with domains on and off; every drill passes.
- Performance numbers recorded and within budget, or a question filed.
- SO-X-a written with the order and rollback.
- Every row of `../STATUS.md` from X0 to X8 is `Ready for review`, and the lead sets `Done`.
