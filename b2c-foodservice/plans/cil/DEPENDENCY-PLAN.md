<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED. -->

# Dependency plan X0 to X9 (four developers)

Workstreams are numbered in a valid build order: a workstream depends only on lower numbers. Inside a workstream, tasks run top to bottom unless the task says otherwise. Never start a task whose dependency is not `Done` or `Ready for review` in `STATUS.md`, **except** where this file says you may build against the mock CIL server first.

## Workstreams

| ID | Workstream | Use cases (report) | Depends on | Owner prerequisites | Developer | Effort (junior days) |
| --- | --- | --- | --- | --- | --- | --- |
| X0 | Foundations: env, CIL GraphQL and identity clients, errors, money, enums, codegen, mock CIL server, fixture recorder, domain switches | none (enables all) | none | none (anonymous sessions need no credentials) | Dev 1 | 5 |
| X1 | Session companion: `malva-cil` at sign-in, demo sign-in and registration; refresh in `proxy.ts`; revoke at sign-out; presentment on market switch | B1, C5 | X0 | none | Dev 1 (spike X1-00 by Dev 4 in wave 1) | 5 |
| X2 | Catalog: brand Stores in the seed, catalog sessions, search and listing, facets, category tree, product page core, related and home strips, scan lookup | A1, C3 | X0 (X3-03 for live ids and ratings; mock until then) | OA-X-e if the seed client lacks the Stores scope | Dev 2 | 9 |
| X3 | Extension subgraph `malva`: `Product.ctId`, `Product.ratingStats`, `Product.recurringPrices`, `Product.variantRefs`, `collectionStores`, `storeStock`, `recurrencePolicies`, `productReviews`, `Customer.subscriptions` | C1, C2, C3, D1 (reads) | none (it is its own package) | OA-X-f (local serve); OA-X-a, OA-X-b, OA-X-c (push) before any live use | Dev 3 | 8 |
| X4 | Saved items on CIL | B4 | X0, X1, X2, X3 (only X1-03, X2-01, X2-04, X3-03 and X3-04 are needed; mock fixtures are fine until X3 is pushed) | none | Dev 4 | 4 |
| X5 | Profile name and password on CIL | B2 | X0, X1 | none | Dev 4 | 3 |
| X6 | Store picker, availability, product-page stock and scan stock from the extension | C2, C3 | X0, X2, X3 | OA-X-c done | Dev 3 | 4 |
| X7 | Public review pages, rating stats, recurrence policies and the subscription list from the extension | C1, D1 (reads) | X0, X1, X2, X3 | OA-X-c done | Dev 4 (rating parts with Dev 2) | 5 |
| X8 | Rollout and cleanup: end-to-end runs with switches on and off, parity checks, performance and limits, branch deploy, deleting dead code, docs | all | X0 to X7 | OA-X-d (branch deploy variables), SO-X-a (switching domains on in production) | Dev 1 leads, all four | 4 (each) |
| X9 | Conditional work: cart, hosted Checkout, orders, reorder and returns on CIL, Managed API Extension, session renewal | A2, A3, A4, C4, B1 | gates named in the file | gates named in the file | the lead decides | not planned |

## The four tracks

| Week | Dev 1 (platform) | Dev 2 (catalog) | Dev 3 (extension) | Dev 4 (account) |
| --- | --- | --- | --- | --- |
| 1 | X0-01 to X0-09 | X2-00 (seed Stores, scope and price spike), X2-01 | X3-00 to X3-05 | Spikes X1-00 (session refresh), X5-00 (account writes), X4-00 (lists); then help Dev 1 record fixtures (X0-08) |
| 2 | X1-01 to X1-08 (merge X1-03 first, on its own) | X2-01 to X2-06 (merge X2-01 and X2-04 first, on their own, because X4 imports them; against the mock until X0 is merged, then live) | X3-06 to X3-10, hand over for OA-X-c | X4-00 follow-ups, X4-01 and X4-02; X4-03 onwards once X1-03, X2-01 and X2-04 are merged (mock shopper token until then) |
| 3 | X1 browser recipe; X8-01 and X8-02 | X2-07 to X2-11; rating parts of X7 with Dev 4 | X6-01 to X6-06 | X5-01 to X5-05; start X7 |
| 4 | X8 lead | X8 parity runs for the catalog | X8 parity runs for stores | X7 to the end; X8 parity runs for the account |

Rules:
- **Day 1 starts in parallel.** Dev 3's package has no dependency on the storefront. Dev 2's first task is seed work and a spike script. Dev 4 runs spikes with plain `node` scripts in `experiments/cil/`. Dev 1 builds X0.
- **Build against the mock.** As soon as X0-07 (mock CIL server) is merged, X2, X4, X5, X6 and X7 code may be built and unit-tested against recorded fixtures, even before X1 or the extension push. Live verification waits for the dependency.
- **Contracts first.** X0 publishes the exact signatures in its section 3. Dev 2, Dev 3 and Dev 4 code against those signatures from day 1. A change to a published signature needs the lead and a note in every affected workstream.

## Waves and gates

| Wave | Content | Gate at the end |
| --- | --- | --- |
| 1 | X0; X3-00 to X3-05; spikes X1-00, X2-00, X4-00, X5-00; the owner sends the CIL team questions (OA-X-g) and prepares OA-X-a and OA-X-f | **G1**: X0 merged and `npm run check` passes; the mock CIL server serves the recorded fixtures; every spike's outcome is written into `QUESTIONS.md` (answered rows) and, where it changes a default, into `ARCHITECTURE.md` by the lead |
| 2 | X1; X2-01 to X2-06; X3-06 to X3-10; X4 | **G2**: the owner has done OA-X-a, OA-X-b and OA-X-c (extension pushed); `node scripts/cil/smoke.mjs` passes against the live project |
| 3 | X2 to the end; X5; X6 | **G3 (per domain)**: the domain runs in a Netlify branch deploy with the switch on (OA-X-d); parity check passes; evidence saved with the switch on and off |
| 4 | X7; X8 | **G4**: X8 definition of done; the owner signs off SO-X-a before any domain is switched on in production |

## Graph

```
X0 ──┬─► X1 ──┬─► X4 ◄─┬── X2 (catalog sessions X2-01, card mapper X2-04)
     │        ├─► X5    │
     │        └─► X7 ◄──┼── X2
     ├─► X2 ──────► X6 ◄┤
     │                  │
X3 ─────────────────────┘ (X3 feeds X2 ids and ratings, X4 ids, X6 stores and stock, X7 reviews and subscriptions)
all ─► X8          X9: only through its gates
```

## File ownership (avoid merge conflicts)

Each developer owns their files. Touch another owner's file only through a small PR the owner reviews.

| Owner | Files |
| --- | --- |
| Dev 1 | `storefront/lib/cil/{urls,config,graphql,identity,errors,money,enums,shopper-cookie,shopper-upkeep,shopper,fallback}.ts`, `storefront/codegen.ts`, `storefront/cil/schema/core.graphql`, `storefront/scripts/cil/*`, `storefront/scripts/mock-cil-server.mjs`, `storefront/scripts/mock-cil/**` (server code; fixtures are shared, see below), `storefront/proxy.ts`, `storefront/lib/session-reconcile.ts`, the auth and `session/market` routes |
| Dev 2 | `storefront/lib/cil/catalog-session.ts`, `storefront/lib/cil/catalog/**`, `storefront/lib/cil/mappers/product*.ts`, `storefront/lib/cil/documents/catalog.graphql`, `storefront/lib/listing/load.ts`, `storefront/lib/pdp/load.ts`, `storefront/lib/related.ts`, the home product loader, `/api/search`, `/api/instore/scan`, `seed/src/steps/brand-stores.ts` and its data |
| Dev 3 | `cil-extensions/**`, `storefront/cil/schema/malva.graphql`, `storefront/lib/cil/stores.ts`, `storefront/lib/cil/documents/stores.graphql`, `storefront/lib/cil/mappers/stores.ts`, `/api/channels`, `/api/availability`, the stores part of `storefront/lib/shell-data.ts` |
| Dev 4 | `storefront/lib/cil/{lists,account,reviews,subscriptions}.ts`, their documents and mappers, `/api/shopping-lists`, `/api/account/profile`, `/api/account/password`, `/api/reviews` (GET product pages), `/api/recurrence-policies`, `/api/recurring-orders` (GET) |

**Shared append zones.** Append at the end only, under a comment line naming your workstream (`// X4`). Never reorder or reformat existing lines. Rebase before you push.
- `storefront/lib/types.ts`
- `storefront/lib/cache-keys.ts`
- `storefront/.env.example`
- `storefront/scripts/mock-cil/fixtures/`: one file per operation, named after the operation, so there are no conflicts
- `storefront/lib/cil/errors.ts`: the code table; send the row to Dev 1

**Dependencies.** Only X0-01 adds npm packages to `storefront/package.json`. Anyone else who needs a package stops and asks (JUNIOR-GUIDE section 8).

## Branches and commits

- The plan lives on branch `cil-migration-plan`. When it is merged, branch from `main`: `git switch -c cil/x<n>-<slug>`, for example `cil/x2-catalog`.
- One task per commit: `cil-x<n>: X<n>-<nn> <summary>`, for example `cil-x2: X2-04 search through CIL`.
- Evidence goes in `plans/evidence/X<n>/` with a `README.md`, as in the main plan.
