<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED. -->

# plans/cil/: move the storefront onto the Commerce Integration Layer

This folder is the implementation plan for serving the Malva Coffee storefront from the commercetools **Commerce Integration Layer** (CIL, the "Experience API") wherever CIL fits. Everything CIL cannot do today **stays in the Next.js routes**. It is written for **four junior developers** working in parallel. Each workstream file holds everything one developer needs.

It builds on two documents. Read them before you start:

1. `../../docs/cil-vs-nextjs-apis.md`: the analysis, with the "Live experiment results" section. That section is the source of every fact this plan relies on.
2. `../../../experiments/cil/`: the experiment scripts (`e01` to `e11`), the fetched core schema `core-schema.graphql`, and the throwaway extension `ext/extensions/gap-probe`. When this plan says "proven in e07", open that script.

## Start here

1. `../JUNIOR-GUIDE.md`: the general rules (task loop, tests, evidence, secrets, questions). **All of it applies here.** Where this folder says something different, this folder wins for X workstreams only.
2. `ARCHITECTURE.md`: what we build, the CIL facts you need, and the decisions `DX-01` to `DX-19`. Read it fully once.
3. `ROUTE-MAP.md`: every route under `storefront/app/api` and what happens to it.
4. `DEPENDENCY-PLAN.md`: who does what, in which order, and the gates.
5. Your workstream file in `workstreams/`. Work through it task by task.

| File | Purpose |
| --- | --- |
| `ARCHITECTURE.md` | Target architecture, measured CIL facts, decisions `DX-01` to `DX-19`, security rules for the extension |
| `ROUTE-MAP.md` | Route by route: CIL core, CIL extension, or stays in Next.js, with the exact missing schema field when it stays |
| `DEPENDENCY-PLAN.md` | Workstreams `X0` to `X9`, the four developer tracks, waves, gates, file ownership |
| `STATUS.md` | Progress per workstream (the lead sets `Done`) |
| `QUESTIONS.md` | Open questions `Q-X-n` (to the owner and to the CIL team), each with the default being built |
| `workstreams/X0-foundations.md` | CIL client, identity client, errors, money, codegen, mock CIL server, domain switches |
| `workstreams/X1-session-companion.md` | The shopper's CIL session next to the app session: sign-in, refresh, sign-out, market |
| `workstreams/X2-catalog.md` | Search, listing, facets, product page core, in-store scan lookup through CIL |
| `workstreams/X3-extension-subgraph.md` | The `malva` schema extension: store list, store stock, ratings, reviews, policies, subscriptions, product ids |
| `workstreams/X4-shopping-lists.md` | Saved items through CIL (read, save one, remove; merge stays) |
| `workstreams/X5-account-profile.md` | Profile name and password through CIL (profile read, phone and addresses stay, with the reason) |
| `workstreams/X6-stores-and-availability.md` | Store picker, availability and product-page stock from the extension |
| `workstreams/X7-reviews-and-subscription-reads.md` | Review pages, rating stats and the subscription list from the extension |
| `workstreams/X8-rollout-and-cleanup.md` | End-to-end runs with the switches on and off, performance, deleting dead code, docs |
| `workstreams/X9-conditional.md` | Work that may only start after a named gate opens: cart, hosted Checkout, orders and reorder on CIL, and more |

Owner-only steps are rows `OA-X-*` and manual tests `M-X-*` in `../TODO-MANUAL-TESTING.md`, as for every other workstream.

## The short version

- The browser keeps talking only to our own `/api/*` routes and pages. **The routes and pages call CIL on the server** instead of `lib/ct/*`, and only for the domains that fit (DX-01).
- **Moves to CIL:**
  - catalog reads: search, facets, listing, product page core, related strips, scan lookup;
  - saved items: read, save one product, remove;
  - profile name change and password change.

  Through our own schema extension it also gets the store list, per-store stock, ratings, recurring prices, review pages, recurrence policies, the subscription list, and commercetools product and variant ids.
- **Stays in Next.js (does not fit):** the cart, checkout, orders, reorder, returns, registration, account deletion, saved cards, the address book, profile read and phone, recurring-order changes, review writes, market switch carry-over, preset bundles, ready-made drink modifiers, home product strips, rate limits. `ROUTE-MAP.md` names the missing field for each one.
- Every CIL path sits behind a **domain switch** (`CIL_DOMAINS`) and falls back to the existing `lib/ct` path when it is off, or when the shopper has no CIL session (DX-05, DX-12).
- Not assessed and not touched: the shopping assistant (`/api/assistant/*`), contact, newsletter, FAQ feedback, and the demo and ops routes (gate, tracker, dev, health). They keep working on `lib/ct` exactly as today.
