<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED. -->

# Architecture of the CIL migration

Read this whole file once before your first task. The decisions at the end (`DX-nn`) are binding, like `../DECISIONS.md`. If a task seems to conflict with one, write a question in `QUESTIONS.md` and keep the decision.

## 1. Today and target

Today (see `storefront/AGENTS.md`, "Architecture (the BFF chain)"):

```
Component → SWR hook (hooks/) → Route Handler (app/api/…) → lib/ct/<namespace>.ts → commercetools HTTP API
Server Component (page) ─────────────────────────────────────┘
```

Target. The browser side does not change. Inside the server, a domain either calls CIL or keeps calling `lib/ct`:

```
Component → SWR hook → Route Handler ─┬─ CIL domain switched on, CIL usable ─► lib/cil/<domain>.ts ─► CIL Experience API (GraphQL)
Server Component (page) ──────────────┤                                                                   │ core subgraph (commercetools)
proxy.ts (cookie upkeep only) ────────┤                                                                   └ malva extension subgraph (ours)
                                      └─ otherwise ─────────────────────► lib/ct/<namespace>.ts ─► commercetools HTTP API (unchanged)
```

- `lib/cil/*` is new. It holds the GraphQL documents, the HTTP clients for GraphQL and for the identity REST endpoints, the mappers from CIL shapes to the existing app types in `lib/types.ts`, and the session handling.
- `cil-extensions/` is a new package next to `storefront/` and `seed/`. It holds our schema extension `malva`, which closes the read gaps of the core schema (store list, store stock, ratings, review pages, policies, subscriptions, commercetools product ids).
- Nothing in `components/` or `hooks/` changes, except where a workstream task says so explicitly. **The app types in `lib/types.ts` are the contract.** A CIL mapper must produce exactly the same type the `lib/ct` mapper produces.

## 2. CIL facts you need (measured on project `spec-test-b2c-food`)

Every fact here was measured with a script in `experiments/cil/`. Do not "correct" one from memory. If CIL behaves differently for you, stop and record it (JUNIOR-GUIDE section 8).

### Hosts (region `us-central1.gcp`, environment `main`)

| What | URL |
| --- | --- |
| Identity (REST) | `https://auth.integration-layer.us-central1.gcp.commercetools.com/{projectKey}/main/session` |
| GraphQL | `https://graphql.integration-layer.us-central1.gcp.commercetools.com/{projectKey}/main/graphql` |
| Extension management (CLI only, owner) | `https://extensions.integration-layer.us-central1.gcp.commercetools.com` |

### Sessions (identity REST)

| Call | Body | Result | Source |
| --- | --- | --- | --- |
| `POST /session` | `{ grant_type: "anonymous", locale, currency, country }`, no auth header | `{ token, expires_in, identity: "anonymous" }`, `expires_in` = 10,799 s (about 3 hours) | e01, e11 |
| `POST /session` with `Authorization: Bearer <anonymous token>` | `{ grant_type: "password", email, password, locale, currency, country }` | `{ token, expires_in, identity: "customer" }`, `expires_in` = 172,799 s (about 2 days) | e05, e11 |
| `PATCH /session` | `{ locale, currency, country }` | `{ token, expires_in, identity }` with a **new token** for the new presentment; the old token keeps the old presentment | e03, X0-09 probe |
| `PUT /session/scope` | `{ storeKey }` | session scoped to a Store | e04, e08 |
| `DELETE /session` | none | session revoked | docs |
| `POST /session` `grant_type: "refresh"` | per the docs page `hosts-and-authorization` | **not measured yet**: spike X1-00 | docs |

- The response has **no refresh token**. It has only `token`, `expires_in` and `identity` (e11). The app's own session cookie lasts 30 days. A CIL customer session lasts 2 days unless it is refreshed.
- A request that needs presentment and has none fails with `SESSION_MISSING_PRESENTMENT`. Always mint with `locale`, `currency` and `country`.
- `Customer.id`, `Cart.id` and `Product.id` are **opaque node ids**, not commercetools ids (e11: `me.id` is not a UUID). The commercetools id is the hidden field `_ctId`, which only an extension can read, with `@requires(fields: "_ctId")` (e07).

### Schema facts that shape the plan

| Fact | Consequence | Source |
| --- | --- | --- |
| `Money` is `{ amount: String!, currencyCode, formatted }`, for example `"14.95"` | Convert the string to integer minor units with string arithmetic (DX-08) | e11 |
| `BrandEnum` values are `malvacoffee` and `malvadrinks` (no hyphen) | Map them back to `malva-coffee` and `malva-drinks` (DX-09) | SDL |
| `FulfilmentEnum` is `collect`, `delivery`, `subscribe` | Same strings as the app | SDL |
| Product attributes are typed per product type: `McfCoffeeAttributes`, `McfAccessoryAttributes`, `McfGiftSetAttributes`, `MalvaCoffeeMachineBundleAttributes`, …; variant attributes are `Mcf…VariantAttributes` | The product shape comes from `attributes { __typename }` | SDL |
| `ProductFilter` has only `categorySlug`, `onSale`, `priceMin`, `priceMax`, `attributes`, `attributeRanges` | No brand, selection or availability filter. Brand comes from the session's Store (DX-04); `avail=1` stays on `lib/ct` | e03, SDL |
| `search` returns `totalCount`, `pageInfo`, `nodes` and `facets { code label options { value label count } }` (at most 10 options per facet, per the docs) | Facets come back with the search; facet codes are attribute paths such as `variants.attributes.roast` | e01, e03 |
| Cursors decode to an offset (`\u0001oggsdt;2`, `\u0001oggsdt;5`) | **Never build or decode cursors** (DX-11). It is an internal format and can change | e11 |
| An unscoped session sees 79 products, including the in-store modifier products `MCF-MOD-*` at $0.00 | Today's listing does not show them. The brand Store scope must hide them, and spike X2-00 proves it | e11 |
| `Availability` is `{ inStock, quantity }` per variant | There is no per-store stock in the core schema. It comes from the extension (X3, X6) | e03 |
| `Store` has only `key`, `name`, `countries`, `languages`; there is no `stores`, `channels` or `inventory` query | The store list comes from the extension | SDL, e07 |
| `AddCartLineInput` has only `sku`, `quantity`, `distributionChannelIdOverride`; `UpdateCartLineCustomFieldsInput` has only `lineId`; `Cart.custom` is `OrderCustom` (only `InstoreOrderTypeCustom`) | Cart lines cannot carry `fulfilment`, `brand`, store, recurrence or bundle data. **The cart stays in Next.js** | e09, e10 |
| `OrderListItem` has no `lines` and no workflow `state`; `OrderLine` has no `key` and no supply channel; `ReturnLine` has `sku` but no line id | `OrderView` cannot be built without loss. **Orders stay in Next.js** (see `ROUTE-MAP.md`) | SDL |
| `AddressBookInput` and `Address` have one `name` and no `phone` | The address book stays in Next.js | SDL, e05 |
| No `Review`, `RecurringOrder`, `RecurrencePolicy` type and no query for them | Reads come from the extension; writes stay in Next.js | SDL, e07 |
| An extension resolver has `ctx.now()` and `ctx.config` only: no commercetools client, no shopper identity | The extension calls the commercetools HTTP API with its own read-only client. Only entity fields on `Customer` may return shopper data (DX-06) | docs, e07 |
| `extend type Customer @key(fields: "id")` and `extend type Product @key(fields: "id")` with `@requires(fields: "_ctId")` composed and resolved | The pattern for X3 | e07 |

## 3. What moves and what stays (summary; details in `ROUTE-MAP.md`)

| Area | Where it runs after this plan | Workstream |
| --- | --- | --- |
| Catalog: search, facets, listing, category pages, product page core (shapes with a green parity test), related strips, in-store scan lookup | CIL core with brand-scoped catalog sessions | X2 |
| Ratings on cards and product page, product ids | CIL extension (`Product.ctId`, `Product.ratingStats`) | X3, X2 |
| Store list, availability, product-page stock, scan stock | CIL extension (`collectionStores`, `storeStock`) | X3, X6 |
| Review pages (public) | CIL extension (`productReviews`) | X3, X7 |
| Recurrence policies | CIL extension (`recurrencePolicies`) | X3, X7 |
| Subscription list | CIL extension (`Customer.subscriptions`), with fallback | X3, X7 |
| Saved items: read, save one product, remove | CIL core (`shoppingLists` and its mutations) plus `Product.ctId` and `Product.variantRefs`, with fallback. Merge and save-from-bag stay | X4 |
| Profile name change, password change | CIL core (`updateProfile`, `changePassword`), with fallback. The profile read stays (`SavedAddress.id` is not a commercetools id) | X5 |
| Shopper CIL session (companion) | CIL identity, held by Next.js | X1 |
| Cart, checkout, orders, reorder, returns, registration, deletion, saved cards, address book, profile read and phone, subscription changes, review writes, own-review marker, market carry-over, bundles, drink modifiers, home product strips, rate limits | **Next.js, unchanged** | none (X9 lists the gates to revisit) |

## 4. Decisions

### DX-01 CIL is called only from our server

The browser never calls CIL and never sees a CIL token. Route Handlers, Server Components and `proxy.ts` call CIL through `lib/cil/*`. The `/api/*` URL contract, the request and response bodies and the SWR hooks stay as they are.
*Why:* the CIL docs require a same-domain proxy to keep the session token in an HttpOnly cookie. The existing contract is covered by tests and used by the in-store mode and the assistant. Keeping it lets four people migrate one route at a time.

### DX-02 Next.js stays the identity authority; the CIL session is a companion

`malva-session` keeps its meaning (`customerId`, `cartId`, `anonymousId`, market, store). Sign-in keeps calling the platform `login` with the guest cart merge (`lib/ct/auth.ts`). After a successful platform sign-in, the server also mints a CIL customer session with the same credentials (password grant) and stores it in the cookie `malva-cil` (DX-15). Registration and demo sign-in do the same after their existing steps.
*Why:* the cart stays in Next.js, so the guest-cart merge must keep working exactly as today. CIL ids are opaque, so CIL cannot tell us the commercetools customer id (e11). Every retained route keeps its existing ownership checks unchanged.

### DX-03 Catalog reads use server-held catalog sessions, never the shopper's session

For catalog reads the server mints its own **anonymous** CIL sessions, one per (scope, market). The scope is a brand (`malva-coffee`, `malva-drinks`) or `all`. They live in a module-level cache in `lib/cil/catalog-session.ts` and are re-minted 10 minutes before `expires_in` runs out. They are never sent to the browser.
*Why:* catalog data is the same for every shopper of a market (B2C, no customer-group prices: X2-00 checks this). Server Components cannot set cookies. Results can be cached with `cachedPublic`.
*Risk:* all catalog traffic of one scope and market uses one CIL session, and CIL rate limits are not documented. X8-04 measures it. If CIL throttles, mint a small pool per key (Q-X-6).

### DX-04 Brands are scoped by one CIL Store per brand

The seed creates the Stores `mcf-brand-malva-coffee` and `mcf-brand-malva-drinks`. Each has its brand's product selection (`mcf-selection-malva-coffee` or `mcf-selection-malva-drinks`), countries US and CA, languages en-US and en-CA, and no channels. A brand catalog session is scoped with `PUT /session/scope { storeKey }`. The scope `all` has no Store.
*Why:* `ProductFilter` has no brand or selection field. The docs say search covers "the Store's assortment".
*Fallback (only if spike X2-00 fails):* add an enum attribute `brand` to every product type, set it on every product through the seed, and filter with `ProductFilter.attributes`. The fallback must also hide the `MCF-MOD-*` modifier products. The non-`mcf-` Store `b2c-retail-store` is not ours: never change it.

### DX-05 Every CIL domain has a switch, and the old path stays until X8

`CIL_DOMAINS` is a comma-separated list of `session`, `catalog`, `lists`, `account`, `stores`, `reviews`, `subscriptions`. The empty default means everything runs on `lib/ct`, exactly as today. `cilEnabled(domain)` in `lib/cil/config.ts` is the only reader. A switched-off domain makes no CIL call at all. The `lib/ct` code of a migrated domain is deleted only in X8, and only when nothing imports it any more.

### DX-06 Security rules for the `malva` extension

1. **Root `Query` fields return public data only**: store list, stock by SKU, recurrence policies, published reviews of a product. Never anything about a customer, order, cart or list.
2. **Shopper data only as entity fields on `Customer`**, read through `@requires(fields: "_ctId")`. The gateway resolves `Customer` only for the session's own `me`, so the field cannot be asked for another customer. A root field that takes a customer id from its arguments is forbidden, because the id would be trusted blindly (report finding 17).
3. **No mutations.** Every write stays in Next.js.
4. The extension calls the commercetools HTTP API with its **own read-only API client**. Its scopes are `view_products`, `view_published_products`, `view_recurring_orders` and `view_recurrence_policies` (from the scope docs: `view_products` also covers channels, inventory entries and reviews). Its values live only in the CIL extension config, set by the owner (OA-X-a, OA-X-c).
5. The HTTP allowlist holds exactly `auth.us-central1.gcp.commercetools.com` and `api.us-central1.gcp.commercetools.com` (OA-X-b).
6. A resolver returns only the fields its type declares. Never an email, never a customer id, never a token. Log ids and counts only.

### DX-07 Product ids in the app stay commercetools ids

`ProductSummary.id`, `Product.id`, review product ids and saved-item ids keep the commercetools product id. A CIL catalog query always selects `ctId` (extension field `Product.ctId`, X3-03). The mapper puts `ctId` into `id`. The CIL node `id` is never stored or sent to the browser.
*Why:* reviews, saved items, cart enrichment, analytics and the `lib/ct` fallbacks all key on commercetools ids.

### DX-08 Money

`lib/cil/money.ts` `toMinorUnits(amount, currencyCode)` parses the decimal string with string arithmetic. USD and CAD have two fraction digits; any other currency throws. Never use `parseFloat(amount) * 100`, and never show `formatted`. The UI keeps formatting with `formatMoney`.

### DX-09 Enum mapping

`lib/cil/enums.ts` is the only place that knows CIL's enum spellings: `brandFromCil('malvacoffee') === 'malva-coffee'`, `brandFromCil('malvadrinks') === 'malva-drinks'`, `fulfilmentFromCil` (identity mapping, still typed). An unknown value returns `undefined` and is logged once.

### DX-10 Typed GraphQL documents

Documents live in `storefront/lib/cil/documents/<domain>.graphql`, one named operation each, with names starting with `Cil` (for example `CilSearchProducts`). `npm run cil:codegen` builds the client schema from `storefront/cil/schema/core.graphql` (the core subgraph SDL) plus `storefront/cil/schema/malva.graphql` (our extension's SDL). It then generates `lib/cil/__generated__/graphql.ts`. `npm run check` runs it, so an invalid document fails the gate. Never write a GraphQL string inline in TypeScript.

### DX-11 Paging without cursors

The listing keeps its `page` URL parameter. Page `n` asks for `first = min(n × PAGE_SIZE, MAX_FIRST)` (`PAGE_SIZE` = 24 in `lib/search/build.ts`) and keeps the last `PAGE_SIZE` nodes. `MAX_FIRST` is the largest `first` the API accepts, and X2-00 measures it (default 100). A page beyond it uses the `lib/ct` path for that request. **Never build, decode or store a cursor.** The format looks like an offset, but it is internal.

### DX-12 No usable CIL shopper session means the old path, never a sign-out

For the customer domains (`lists`, `account`, `subscriptions`) a request uses CIL only when all of these hold:
- `malva-cil` exists;
- it belongs to the signed-in `customerId`;
- it has not expired, or could be refreshed.

Otherwise the request uses the `lib/ct` path. The shopper is never signed out because of CIL. The reason is logged as `cil_fallback` with the domain and one of `no_session`, `expired`, `other_customer` or `cil_error`.
*Why:* a CIL customer session lasts 2 days and has no refresh token, while the app session lasts 30 days. Signing shoppers out after 2 idle days would be a visible regression (Q-X-2).

### DX-13 Errors and fallbacks

- `lib/cil/errors.ts` maps every `UserErrorCode` the app can meet to an existing `ErrorCode` (`lib/errors.ts`) or domain code (`lib/api-domain.ts`). Use the table in X0-04. No new code is added without a question.
- Transport failures (network, timeout, HTTP 5xx, GraphQL `errors`) become `CilError`.
- **Reads** in a switched-on domain fall back to the `lib/ct` path once, on `CilError`, and log `cil_fallback` with reason `cil_error`.
- **Writes never fall back** (a write might have happened). They answer `upstream_unavailable` (503).

### DX-14 Timeouts

Every CIL call (GraphQL and identity) uses `AbortSignal.timeout(2500)`. A timeout is a `CilError` of kind `timeout`. The extension's own calls to the commercetools API use 1500 ms, so the resolver answers before the gateway gives up.

### DX-15 The `malva-cil` cookie

- Name `malva-cil`. Attributes `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` outside `NODE_ENV=development`, `Max-Age` = the token's remaining seconds.
- The value is a token signed like `malva-session` (HS256 with `SESSION_SECRET`, `lib/cil/shopper-cookie.ts`) holding `{ v: 1, token, exp, cid, market: { locale, currency, country } }`:
  - `exp` is the expiry in epoch seconds;
  - `cid` is the app's `customerId` at mint time;
  - `market` is the presentment the session was last set to.
- Signing stops a shopper from editing `cid` or `exp`. CIL still validates the token itself.
- `getShopperToken()` returns a token only when `cid` equals the session's `customerId` (DX-12).
- Sign-out deletes the cookie and revokes the session (best effort).

### DX-16 Tests never call CIL

- Unit tests mock `cilQuery` and the identity functions, or `fetch`.
- Mapper tests use **recorded fixtures**: real responses saved by `scripts/cil/record.mjs` into `storefront/scripts/mock-cil/fixtures/` with tokens removed.
- Browser checks without credentials use `node scripts/mock-cil-server.mjs`, which serves the same fixtures (X0-07). Live checks use your own `.env.local`.

### DX-17 Only the owner pushes the extension

`commercetools integration-layer extension push` replaces the project's **one** extension bundle. Only the owner runs it, after review (OA-X-c). Developers run the extension locally (`extension serve`, subgraph endpoint) and test it with unit tests.

### DX-18 Out-of-scope consumers keep working

The shopping assistant (`lib/ct/assistant-*.ts`, `/api/assistant/*`), the in-store companion (`APP_MODE=instore`) and the preset bundles (`lib/preset-bundle`, `lib/ct/preset-bundles.ts`) import `lib/ct` functions. **Never change the signature or behaviour of a `lib/ct` function they import.** A migrated domain changes the caller (the route or the page loader), not the `lib/ct` function. The in-store mode is a consumer of the catalog, so every X2 and X6 browser recipe also runs with `APP_MODE=instore`.

### DX-19 The extension returns allowlisted JSON records where the app already has a tested mapper

- For stores, recurrence policies, reviews and subscriptions, the extension returns `MalvaRecord { id, json }`. `json` is the commercetools resource reduced to an **allowlist** of the properties the app's existing pure mapper reads:
  - `mapChannel` in `lib/mappers/channel.ts`;
  - the recurrence-policy mapper in `lib/mappers/recurrence-policy.ts`;
  - the review mapper in `lib/mappers/review.ts`;
  - `mapRecurringOrder` in `lib/mappers/recurring-order.ts`.
- The app parses `json` and calls that mapper, so the CIL path gives **exactly** the same view as the `lib/ct` path, with no business rule written twice.
- Small numeric data is typed instead: `Product.ctId`, `Product.ratingStats`, `Product.recurringPrices` and `storeStock`.
- Every allowlist has a test proving that it drops customer ids, emails and addresses (DX-06 point 6).

*Why:* the app's mappers carry many tested rules (hours parsing, address fallbacks, skip counters). Porting them into the extension would create a second copy that drifts.

## 5. Glossary

| Term | Meaning |
| --- | --- |
| CIL | Commerce Integration Layer, the project-scoped GraphQL BFF of commercetools ("Experience API") |
| Core subgraph | The schema CIL generates from the project (`cil/schema/core.graphql`) |
| Extension subgraph | Our own GraphQL types and resolvers (`cil-extensions/extensions/malva`), composed into the same API |
| Catalog session | An anonymous CIL session the server holds for catalog reads (DX-03) |
| Shopper session | The signed-in customer's CIL session, in the cookie `malva-cil` (DX-15) |
| Domain switch | One entry of `CIL_DOMAINS` (DX-05) |
| Fallback | Running the existing `lib/ct` path for one request (DX-12, DX-13) |
