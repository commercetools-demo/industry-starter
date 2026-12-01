<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED. -->

# Workstream X3: the `malva` extension subgraph

Read first, in this order: `../../JUNIOR-GUIDE.md`, `../README.md`, `../ARCHITECTURE.md` (especially DX-06, DX-07, DX-14, DX-17 and DX-19), then the experiment that proved the pattern: `experiments/cil/ext/extensions/gap-probe/src/extension.ts` and `experiments/cil/e07-extension-subgraph.mjs`. Then read this whole file.

Load the skill `commercetools-integration-layer` before X3-00 and keep it loaded. Its CLI flow (init, serve, validate, push) and its rules for schema extensions are binding. Load `commercetools-platform` before each resolver task: it is the reference for the HTTP API endpoints and query predicates. Do not guess an endpoint or a predicate; copy the one the matching `lib/ct` function already uses.

## 1. Header

| Field | Value |
| --- | --- |
| ID | X3 |
| Name | Extension subgraph `malva`: commercetools product ids, rating stats, recurring prices, collection stores, store stock, recurrence policies, public review pages, the signed-in customer's subscriptions |
| Depends on | nothing (its own package). X0-03 copies section 3 of this file into the storefront, so **section 3 is frozen** once X0-03 is merged: change it only with the lead |
| Developer | Dev 3 |
| Owner prerequisites | OA-X-f (a CLI login that can run `extension serve` locally). OA-X-a (the extension's read-only API client), OA-X-b (allowlist) and OA-X-c (push) before any live use through CIL |
| Estimated effort | 8 days |
| Branch | `cil/x3-extension-subgraph` |
| Commit format | `cil-x3: X3-nn <summary>` |

## 2. Goal and scope

**Goal.** CIL can answer the reads the core schema lacks (ROUTE-MAP rows marked "CIL ext"), safely, with the same data the `lib/ct` path reads today.

In scope:
- the new package `b2c-foodservice/cil-extensions/`;
- the extension `malva` (typeDefs, resolvers, unit tests);
- local serving;
- the SDL export into the storefront;
- the push hand-off to the owner;
- the extension checks of `scripts/cil/smoke.mjs`.

Out of scope:
- any storefront route (X2, X6, X7 wire them);
- any mutation (DX-06);
- Managed API Extensions (X9-E).

## 3. The SDL (contract; frozen after X0-03)

```graphql
extend schema @link(url: "https://specs.apollo.dev/federation/v2.3", import: ["@key", "@external", "@requires"])

type Query {
  "Collection stores of a country: supply channels with role InventorySupply and a key starting with mcf-store-. Public. Each record's json is an allowlisted commercetools Channel (DX-19)."
  collectionStores(country: String!): [MalvaRecord!]!
  "Inventory entries of up to 50 SKUs, across every supply channel and the online entry. Public."
  storeStock(skus: [String!]!): [MalvaStockEntry!]!
  "Every recurrence policy. Public. Each record's json is an allowlisted commercetools RecurrencePolicy."
  recurrencePolicies: [MalvaRecord!]!
  "One page of a product's reviews. productId is the commercetools product id. Public. Each record's json is an allowlisted commercetools Review with no customer reference."
  productReviews(productId: ID!, offset: Int! = 0, limit: Int! = 5, sort: MalvaReviewSort! = NEWEST): MalvaReviewPage!
}

"A commercetools resource reduced to an allowlist, as JSON text. Parse it and pass it to the app's existing mapper (DX-19)."
type MalvaRecord {
  id: ID!
  json: String!
}

type MalvaStockEntry {
  sku: String!
  "Supply channel id; null for the online entry, which has no channel."
  channelId: ID
  channelKey: String
  availableQuantity: Int!
  restockableInDays: Int
  expectedDelivery: String
  minCartQuantity: Int
  maxCartQuantity: Int
}

enum MalvaReviewSort { NEWEST HIGHEST LOWEST }

type MalvaReviewPage {
  total: Int!
  reviews: [MalvaRecord!]!
}

type MalvaRatingStats {
  average: Float!
  count: Int!
  oneStar: Int!
  twoStars: Int!
  threeStars: Int!
  fourStars: Int!
  fiveStars: Int!
}

type MalvaMoney {
  centAmount: Int!
  currencyCode: String!
}

type MalvaRecurringPrice {
  sku: String!
  policyId: ID!
  value: MalvaMoney!
}

"A variant's SKU and its commercetools variant id (an integer, 1 for the master variant)."
type MalvaVariantRef {
  sku: String!
  variantId: Int!
}

extend type Product @key(fields: "id") {
  id: ID! @external
  _ctId: ID! @external
  "The commercetools product id (DX-07)."
  ctId: ID! @requires(fields: "_ctId")
  "Null when the product has no reviews."
  ratingStats: MalvaRatingStats @requires(fields: "_ctId")
  "Recurring (subscription) prices of every variant in one currency and country."
  recurringPrices(currency: String!, country: String!): [MalvaRecurringPrice!]! @requires(fields: "_ctId")
  "Every variant's SKU with its commercetools variant id (saved items key on it)."
  variantRefs: [MalvaVariantRef!]! @requires(fields: "_ctId")
}

extend type Customer @key(fields: "id") {
  id: ID! @external
  _ctId: ID! @external
  "The signed-in customer's recurring orders. Each record's json is an allowlisted commercetools RecurringOrder."
  subscriptions: [MalvaRecord!]! @requires(fields: "_ctId")
}
```

Why this is safe (DX-06):
- The four root fields return public data. Review records never carry a customer reference.
- `Customer.subscriptions` is an entity field. The gateway resolves `Customer` only for the session's own `me`, and federation's `_entities` is not exposed to clients, so a shopper cannot ask for another customer.

## 4. Design

### D1. Package layout

Copy `experiments/cil/ext/` to `b2c-foodservice/cil-extensions/`.
- **Do not copy:** `node_modules/`, `dist/`, `.env`, `serve.out` and `extensions/gap-probe/`.
- Rename `extensions/hello-world` to `extensions/malva`, and update `package.json` names.
- Keep the scaffold's tooling (pnpm, Vitest, ESLint, TypeScript) as the CLI generated it.
- Add the SPDX header to every new file.

```
cil-extensions/
  package.json, pnpm-workspace.yaml, tsconfig.base.json, eslint.config.js, .gitignore (node_modules, .env, dist, serve.out)
  README.md                      ← how to serve, test, export the SDL; the owner's push steps (X3-10)
  scripts/export-sdl.mjs         ← writes ../storefront/cil/schema/malva.graphql from the typeDefs (X3-09)
  extensions/malva/
    package.json, tsconfig.json
    src/extension.ts             ← exports typeDefs and resolvers (the shape the CLI expects; see the scaffold)
    src/schema.ts                ← the SDL of section 3 as one string constant
    src/ct.ts                    ← token cache, fetch with timeout, JSON helpers
    src/batch.ts                 ← per-request batching of product reads
    src/allowlists.ts            ← pick functions for Channel, RecurrencePolicy, Review, RecurringOrder
    src/resolvers/*.ts           ← one file per field group
    src/**/*.test.ts
```

### D2. Configuration (`ctx.config`, set by the owner in OA-X-c; locally in `cil-extensions/.env`)

| Key | Meaning |
| --- | --- |
| `CT_PROJECT_KEY` | `spec-test-b2c-food` |
| `CT_AUTH_URL` | `https://auth.us-central1.gcp.commercetools.com` |
| `CT_API_URL` | `https://api.us-central1.gcp.commercetools.com` |
| `CT_CLIENT_ID`, `CT_CLIENT_SECRET` | The read-only client from OA-X-a. **Secret.** Never in git, logs, tests or evidence |
| `CT_SCOPES` | `view_products:spec-test-b2c-food view_published_products:spec-test-b2c-food view_recurring_orders:spec-test-b2c-food view_recurrence_policies:spec-test-b2c-food` |

`cil-extensions/.env.example` lists the names only. A resolver that finds a key missing throws `Error('malva_config_missing')` and logs nothing else.

### D3. `src/ct.ts`

```ts
export interface Ctx { now(): number; config: Readonly<Record<string, string>> }
/** Client-credentials token with the configured scopes; cached in module scope until 60 s before expiry. */
export async function ctToken(ctx: Ctx): Promise<string>;
/** GET {CT_API_URL}/{CT_PROJECT_KEY}{path}, with the token and AbortSignal.timeout(1500) (DX-14). Throws Error('ct_<status>') on non-2xx. */
export async function ctGet<T>(ctx: Ctx, path: string): Promise<T>;
/** Builds `?where=...&limit=...` with encodeURIComponent on every value. */
export function query(params: Record<string, string | number | string[] | undefined>): string;
```

- Module state may or may not survive between requests in the deployed sandbox. The cache is an optimisation, never a requirement.
- Use `ctx.now()` for time, never `Date.now()`. The runtime provides `ctx.now`.
- Never log a token, an id of a customer, or a response body. Log `{ evt, path without query, status, ms }` at most.

### D4. Batching product reads (`src/batch.ts`)

A search page asks for `ratingStats` and `ctId` on up to 24 products in one GraphQL request. The gateway sends them to our subgraph as one `_entities` call, and the field resolver runs once per product. `ctId` needs no HTTP call: it returns `parent._ctId`. `ratingStats` and `recurringPrices` must not make 24 HTTP calls:
- `batchProjections(ctx, ids: string[], opts)` collects the ids requested in the same tick with `queueMicrotask`;
- it issues one `GET /product-projections?where=id in (...)&limit=<n>`. For `recurringPrices` it adds the price selection parameters that `lib/ct/product-detail.ts` uses for recurring prices; read that function and copy them;
- it resolves each caller with its own projection (or `null`).
- Chunks of 50 ids at most. Unit test: 24 concurrent calls make exactly one fetch.

### D5. Each field: where its data comes from

For every field, **read the named `lib/ct` function first** and copy its endpoint, predicate, expansions and sort. The allowlist keeps exactly the properties the named app mapper reads: open the mapper and list every property it touches, including nested ones.

| Field | Copy the read from | Feed the app mapper | Allowlist must drop |
| --- | --- | --- | --- |
| `collectionStores(country)` | `getStoresForCountry` in `storefront/lib/ct/channels.ts` | `mapChannel` (`lib/mappers/channel.ts`) | anything not read by `mapChannel` (for example `roles`, `reviewRatingStatistics`, `createdBy`, `lastModifiedBy`) |
| `storeStock(skus)` | `getInventoryDetail` and `getAvailabilityForSkus` in `storefront/lib/ct/inventory.ts` | typed (no mapper) | n/a; reject more than 50 SKUs and any SKU failing `assertValidSku`'s pattern (copy the regex) |
| `recurrencePolicies` | `getRecurrencePolicies` (find it with `grep -rn "recurrence-policies\|recurrencePolicies()" storefront/lib/ct`) | the mapper in `lib/mappers/recurrence-policy.ts` | `createdBy`, `lastModifiedBy` |
| `productReviews(...)` | `listProductReviews` in `storefront/lib/ct/reviews.ts` (predicate, sort, offset, limit; the `pageSize` is 5) | the review mapper in `lib/mappers/review.ts` | **`customer`**, `target` (not needed), `createdBy`, `lastModifiedBy`, `uniquenessValue` (it contains the customer id) |
| `Product.ctId` | none | none | n/a |
| `Product.ratingStats` | `reviewRatingStatistics` of the product projection; see how `mapRatingStats` reads it | typed | n/a |
| `Product.recurringPrices` | the recurring price read used for `VariantView.recurring` (`lib/mappers/variant.ts`; trace it back to `lib/ct/product-detail.ts`) | typed | n/a |
| `Product.variantRefs` | the same batched projection: `masterVariant` and `variants`, `{ sku, id }` each | typed | n/a |
| `Customer.subscriptions` | `listRecurringOrders` in `storefront/lib/ct/recurring-orders.ts`, with the customer id from `parent._ctId` | `mapRecurringOrder` (`lib/mappers/recurring-order.ts`) | `customer`, `customerEmail`, `billingAddress`, `shippingAddress`, `createdBy`, `lastModifiedBy`, unless `mapRecurringOrder` reads one of them. If it does, stop and write a question: an address of the shopper's own subscription may be fine, but the lead decides |

Notes:
- The predicates take ids and SKUs from GraphQL arguments. Validate them before building a predicate: a commercetools id must match the UUID regex, and a SKU must match the app's SKU pattern. A bad value returns an empty result, never an error with the value in it.
- Clamp every public root field, because any anonymous CIL client can call it:
  - `productReviews`: `limit` to 1..20 and `offset` to 0..10,000. Outside the range, clamp; do not error.
  - `storeStock`: at most 50 SKUs.
  - `collectionStores`: `country` must be a two-letter code, else an empty list.
  - Test: `'productReviews clamps limit and offset'`.
- Rating stats are public product data, so `ratingStats` is safe on `Product`.
- An HTTP error in a resolver throws `Error('malva_upstream')`. CIL turns that into a GraphQL error for that field, and the storefront falls back (DX-13).

## 5. Tasks

- [ ] **X3-00 Read and prepare.** [SKILL: commercetools-integration-layer]
  - Read everything in the "Read first" line.
  - Confirm you can run the CLI: `commercetools --version` and `commercetools integration-layer --help`. If you have no login that can run `extension serve` (OA-X-f), build and unit-test without it and mark X3-08 `blocked: OA-X-f`.
  - Write one paragraph in `plans/evidence/X3/README.md` restating, in your own words, why root fields may only return public data (DX-06).

- [ ] **X3-01 Package.** Create `cil-extensions/` as in D1.
  - `pnpm install && pnpm test` must pass with the renamed `malva` extension, which still answers the scaffold's hello field.
  - Commit `pnpm-lock.yaml`. Add `cil-extensions/.env` and `cil-extensions/.env.local` to the repository's ignore rules, and check with `git check-ignore -v cil-extensions/.env`.

- [ ] **X3-02 `src/ct.ts` and `src/batch.ts`** (D3, D4). Tests with a mocked `fetch`:
  - `'the token is fetched once and reused until 60 s before expiry'`
  - `'a slow commercetools answer is aborted after 1500 ms'`
  - `'a non-2xx answer throws ct_<status> without the body'`
  - `'24 concurrent projection requests make one fetch'`
  - `'more than 50 ids are split into chunks of 50'`

- [ ] **X3-03 `Product.ctId` and `Product.ratingStats`.** Write `src/schema.ts` with the full SDL of section 3, then the `Product` resolvers.
  - `ctId` returns `parent._ctId`.
  - `ratingStats` uses `batchProjections` and maps `reviewRatingStatistics` (`averageRating`, `count`, `ratingsDistribution`) to `MalvaRatingStats`. It returns `null` when `count` is 0 or the statistics are absent.
  - Tests:
    - `'ctId returns the hidden commercetools id'`
    - `'ratingStats maps the distribution to oneStar..fiveStars'`
    - `'ratingStats is null for a product without reviews'`
    - `'an invalid _ctId returns null without a fetch'`

- [ ] **X3-04 `Product.recurringPrices` and `Product.variantRefs`.** Follow D5. `recurringPrices` returns one entry per variant SKU and per recurring price in the requested currency and country. `variantRefs` returns the master variant and every other variant.
  - Tests (use one recorded projection from `seed` data or the mock-ct fixtures, ids only):
    - `'recurringPrices returns the subscription prices of the requested market'`
    - `'a product without recurring prices returns an empty list'`
    - `'variantRefs lists the master variant with id 1 and every other variant'`

- [ ] **X3-05 `collectionStores` and `recurrencePolicies`.** Write `src/allowlists.ts` `pickChannel` and `pickRecurrencePolicy`, then the resolvers.
  - Tests:
    - `'collectionStores(US) returns the six mcf-store- channels'` (fixture)
    - `'collectionStores(CA) returns an empty list'`
    - `'pickChannel keeps every property mapChannel reads'`: run the storefront's `mapChannel` on `JSON.parse(record.json)` and on the full fixture, and expect equal results. Import the mapper through a relative path in the test only. If the toolchain cannot import it, copy the mapper's expected output for the fixture into the test instead.
    - `'pickRecurrencePolicy drops createdBy and lastModifiedBy'`

- [ ] **X3-06 `storeStock`.** Tests:
  - `'storeStock returns the online entry with channelId null'`
  - `'storeStock returns one entry per store channel'`
  - `'more than 50 SKUs return an empty list'`
  - `'an invalid SKU is ignored'`

- [ ] **X3-07 `productReviews` and `Customer.subscriptions`.** Write `pickReview` and `pickRecurringOrder`, then the resolvers.
  - Tests:
    - `'a review record never contains customer, uniquenessValue or an email'`: assert on the **string** `json`, for example that it does not contain `"customer"`, `"uniquenessValue"` or `@`
    - `'productReviews sorts newest, highest and lowest as listProductReviews does'`
    - `'productReviews with a non-UUID productId returns total 0 without a fetch'`
    - `'productReviews clamps limit and offset'`
    - `'subscriptions read only the parent customer's recurring orders'`: the predicate contains `parent._ctId` and nothing from arguments
    - `'a subscription record never contains customerEmail'`
    - `'pickRecurringOrder keeps every property mapRecurringOrder reads'` (as in X3-05)

- [ ] **X3-08 Serve locally and prove composition.** `blocked: OA-X-f` until that is done.
  1. Put your **own** read-only client values (from OA-X-a; ask the owner to share them with you through the agreed secret channel, never chat) into `cil-extensions/.env`.
  2. Run `commercetools integration-layer extension serve` **without** `--gateway` (report finding 18: the local gateway sends core queries to the wrong host). Query the subgraph at `http://localhost:4010/graphql` with `_entities`, as `experiments/cil/e07-extension-subgraph.mjs` does.
  3. Run the CLI's validate step from the skill against the live core schema.
  4. Save trimmed outputs in `plans/evidence/X3/` (ids, keys and counts only): one `_entities` call for `Product.ctId`/`ratingStats`/`recurringPrices`, one for `Customer.subscriptions` with a demo customer's id, and the four root fields.
  The allowlist must contain the two commercetools hosts for the resolvers to reach them when served through CIL. Locally the CLI may or may not enforce it. Record which.

- [ ] **X3-09 SDL export.** `scripts/export-sdl.mjs` imports `src/schema.ts` and writes `../storefront/cil/schema/malva.graphql`. Then run `cd ../storefront && npm run cil:codegen`.
  - Test: `'the exported SDL equals section 3 of the plan'`. Compare after normalising whitespace. Keep a copy of section 3 in `cil-extensions/extensions/malva/src/schema.contract.graphql` for this test.

- [ ] **X3-10 Owner hand-off for the push.** Write `cil-extensions/README.md` section "Push (owner only)" with numbered commands. Take each command from the skill; do not invent flags. Cover:
  1. log in with the `manage_commerce_integration_layer` client;
  2. set the config keys of D2, with the secret ones as secrets;
  3. add the two allowlist hosts (OA-X-b);
  4. validate;
  5. push;
  6. `extension status`;
  7. run `cd storefront && node scripts/cil/smoke.mjs`.

  Also add the extension checks to `scripts/cil/smoke.mjs`:
  - `search(first: 1) { nodes { ctId ratingStats { count } } }` answers a UUID;
  - `collectionStores(country: "US")` has 6 records;
  - `storeStock(skus: ["MCF-POD-EMBER-10"])` has an entry with `channelId` null;
  - `recurrencePolicies` is not empty;
  - `productReviews` for one seeded product has `total > 0`;
  - as a demo customer, `me { subscriptions { id } }` answers without error.

  Set `../STATUS.md` X3 to `Ready for review`, with the note "waiting for OA-X-c".

## 6. Scenarios checklist

- [ ] Root fields are public only: `'a review record never contains customer, uniquenessValue or an email'`
- [ ] Shopper data only through the entity: `'subscriptions read only the parent customer's recurring orders'`
- [ ] No N+1 on listings: `'24 concurrent projection requests make one fetch'`
- [ ] Bad input never reaches a predicate: `'productReviews with a non-UUID productId returns total 0 without a fetch'`, `'an invalid SKU is ignored'`
- [ ] Parity with the app mappers: `'pickChannel keeps every property mapChannel reads'`, `'pickRecurringOrder keeps every property mapRecurringOrder reads'`
- [ ] The contract holds: `'the exported SDL equals section 3 of the plan'`

## 7. Browser recipe

The extension has no UI. Its live proof is X3-08 (local) and, after OA-X-c, `node scripts/cil/smoke.mjs` (all `OK`), saved as `plans/evidence/X3/smoke-after-push.txt`.

## 8. Definition of done

- All tasks ticked; `cd cil-extensions && pnpm test && pnpm lint` passes. In the storefront, `npm run check` passes with the exported SDL.
- Section 6 ticked. Evidence README lists every file.
- `TODO-MANUAL-TESTING.md` rows OA-X-a, OA-X-b, OA-X-c and OA-X-f reference the README section "Push (owner only)".
- No secret in git: `git grep -n "CT_CLIENT_SECRET=" -- cil-extensions` finds only `.env.example` with an empty value.
