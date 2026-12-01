<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED. -->

# Workstream X2: Catalog through CIL

Read first, in this order:
1. `../../JUNIOR-GUIDE.md`
2. `../ARCHITECTURE.md`: DX-03, DX-04, DX-07, DX-08, DX-09, DX-11, DX-18
3. `storefront/AGENTS.md`: "Multibrand", "Browse and cart core (workstream G)", "Product detail (workstream H)"
4. the files `storefront/lib/listing/load.ts`, `storefront/lib/search/params.ts`, `storefront/lib/search/build.ts`, `storefront/lib/search/facet-config.ts`, `storefront/lib/mappers/product-summary.ts`, `storefront/lib/pdp/load.ts`, `storefront/lib/mappers/product-detail.ts`, `storefront/lib/related.ts`
5. this whole file.

Load `commercetools-integration-layer` and `commercetools-storefront` before X2-00, and `commercetools-platform` before the seed task.

## 1. Header

| Field | Value |
| --- | --- |
| ID | X2 |
| Name | Catalog: brand Stores in the seed, catalog sessions, search, listing, facets, category tree (if the spike allows), product page core, related strips, scan lookup |
| Depends on | X0 (merged before X2-01). X3-03 (`Product.ctId`, `ratingStats`) and X3-04 (`recurringPrices`) for live runs; use the mock CIL server and fixtures until OA-X-c is done |
| Developer | Dev 2 |
| Owner prerequisites | Q-X-4 (brand Stores; default yes). OA-X-e only if the seed client lacks the Stores scope |
| Estimated effort | 9 days |
| Branch | `cil/x2-catalog` (the seed step may go in its own branch `cil/x2-seed-stores` so it merges in wave 1) |
| Commit format | `cil-x2: X2-nn <summary>` |

## 2. Goal and scope

**Goal.** With `CIL_DOMAINS` containing `catalog`, the listing, search, product page and scan lookup read the catalog from CIL. Shoppers see the same products, prices, facets and pages as with the switch off. Anything CIL cannot match falls back for that request (DX-11, DX-13).

In scope: everything in section 5.

Out of scope:
- `avail=1` (stays on `lib/ct`).
- Stock on the product page (X6).
- Recurrence policies (X7).
- Home product strips (stay: no `key` argument on `Query.product`).
- The preset bundle page and the cart.
- The assistant (DX-18).

## 3. Contracts

`storefront/lib/cil/catalog-session.ts` (`import 'server-only'`):

```ts
export type CatalogScope = BrandSlug | 'all';
/** A cached anonymous CIL session for the scope and market (DX-03). Re-minted 600 s before expiry. One mint at a time per key. */
export async function getCatalogToken(scope: CatalogScope, market: CilMarket): Promise<string>;
/** Runs fn with the token. On CilError 'unauthenticated' it drops the cached session and retries once with a fresh one. */
export async function withCatalogToken<T>(scope: CatalogScope, market: CilMarket, fn: (token: string) => Promise<T>): Promise<T>;
/** Tests only. */
export function resetCatalogSessionsForTest(): void;
```

`storefront/lib/brands.ts`: append the field `cilStoreKey: string` to `BrandConfig`, with the values `mcf-brand-malva-coffee` and `mcf-brand-malva-drinks`.

`storefront/lib/cil/catalog/*` (server-only, except mappers, which are pure):

| File | Exports |
| --- | --- |
| `search-variables.ts` (pure) | `buildCilSearchVariables(params: ListingParams, ctx): { variables; skip?: FallbackReason }` |
| `product-summary.ts` (pure) | `mapCilProductSummary(node, ctx): ProductSummary` |
| `facets.ts` (pure) | `mapCilFacets(facets, facetConfig, selected): <the facet view type loadListing returns today>` |
| `listing.ts` | `loadListingViaCil(input: ListingInput): Promise<ListingResult>`, `loadCountViaCil(...)` |
| `product-detail.ts` (pure) | `CIL_ATTRIBUTE_TYPENAME_TO_PRODUCT_TYPE`, `mapCilProductDetail(node, ctx)` |
| `pdp-shapes.ts` (pure) | `CIL_PDP_SHAPES: ReadonlySet<ProductShape>` |
| `pdp.ts` | `loadProductCoreViaCil(sku, ctx)` |
| `scan.ts` | `getScanProductViaCil(sku, ctx)` |

Documents in `storefront/lib/cil/documents/catalog.graphql`: `CilSearchProducts`, `CilProductBySku`, `CilScanProduct`. Each selects `ctId` (DX-07) and never selects the node `id`.

## 4. Design

### D1. Brand Stores (seed)

Add a seed step `brand-stores`. Follow exactly how `seed/src/selections.ts` is wired: the resource kind in `seed/src/api.ts`, the step in `seed/src/seed.ts`, `--dry-run`, the idempotent sync, `verify`.

| Key | Name (en-US, en-CA) | Product selections | Countries | Languages | Channels |
| --- | --- | --- | --- | --- | --- |
| `mcf-brand-malva-coffee` | Malva Coffee | `mcf-selection-malva-coffee`, active | US, CA | en-US, en-CA | none |
| `mcf-brand-malva-drinks` | Malva Drinks | `mcf-selection-malva-drinks`, active | US, CA | en-US, en-CA | none |

- Never touch the Store `b2c-retail-store`, which is not ours.
- Add both keys to the seed's cleanup manifest so they can be removed.
- The update action names and the draft shape come from the `commercetools-platform` skill or the Knowledge MCP. Do not write them from memory.

### D2. Catalog sessions

- Cache key `${scope}|${locale}|${currency}|${country}`. For a brand scope: mint anonymous, then `setStoreScope(token, BRANDS[scope].cilStoreKey)`. For `all`: no scope.
- **Single flight.** Store the in-flight promise in the map, so 20 concurrent requests cause one mint. A failed mint is removed from the map at once, so the next request retries.
- In serverless, every cold start mints again. That is expected: a mint is one REST call (two for a brand).
- The pages' market comes from the URL (the session market equals it on page requests, per FIX-2). Routes use `getMarket()`.

### D3. Listing: parameters to CIL variables (`buildCilSearchVariables`)

| Listing input (`parseListingParams`) | CIL variable | Rule |
| --- | --- | --- |
| scope `/category/<slug>` | `filter.categorySlug` | Only when X2-00 proved that subcategories are included. Otherwise `skip: 'unsupported_filter'` for category pages and keep the category pages on `lib/ct` (write this in evidence) |
| scope `/shop` | none | |
| scope `/search?q=` | `query`, `queryMode` as decided in X2-00 | |
| `f_<facet>=a,b` | `filter.attributes: [{ code, values: [a, b] }]` | `code` is the form X2-00 proved (`roast` or `variants.attributes.roast`). The facet-to-attribute map comes from `lib/search/facet-config.ts`; never hard-code names. A facet whose definition is not a plain attribute → `skip: 'unsupported_filter'` |
| range facets (if any in `facet-config.ts`) | `filter.attributeRanges` | |
| `sort` | `sort: { field, direction }` | `RELEVANCE`, `PRICE`, `NAME` or `NEWEST`. An app sort value without a CIL equivalent → `skip: 'unsupported_filter'` |
| `page = n` | `first = min(n × PAGE_SIZE, MAX_FIRST)` | If `n × PAGE_SIZE > MAX_FIRST` → `skip: 'beyond_max_first'` (DX-11). After the call keep the last `PAGE_SIZE` nodes. `totalCount` gives the page count |
| `avail=1` | none | `skip: 'unsupported_filter'` |

The function is pure and fully unit-tested. `loadListingViaCil` throws `new CilSkip(skip)` when `skip` is set, and `withCilFallback` runs the existing path.

### D4. Listing: results to app types

- `ProductSummary`: open `lib/mappers/product-summary.ts`. For **every** field it sets, find the CIL field in `CilSearchProducts`. Write the mapping as a table in `plans/evidence/X2/product-summary-mapping.md`. If a field has no CIL source, stop and write `Q-X-<next>` with what is missing, before building around it.
  - Fields with a known source:
    - `id` ← `ctId` (DX-07);
    - prices ← `price`, `priceBeforeDiscount`, `discountedPrice` through `toAppMoney` (DX-08);
    - images ← `images` and `defaultVariant.images`, passed through `transformListingImageUrl` exactly like today;
    - rating ← `ratingStats` (X3);
    - brand: the scope of the request.
  - `matchedSku`: if today's card shows the matched variant of a facet filter, use `matchingVariants[0].sku` (check what it returns in X2-00).
- Facets: `mapCilFacets` shows only the facets `facet-config.ts` defines, in its order, with its labels. Option values and counts come from CIL. CIL keeps at most 10 options per facet. If any configured facet has more than 10 values in the seed today, write `Q-X-<next>`: the facet would lose options.
- Search relevance differs between engines. X2-00 records the overlap for 5 queries. Parity tests (D7) compare sets for `shop` and category scopes, **not** for free-text search order.

### D5. Product page core

- `loadProductPage` (`lib/pdp/load.ts`) keeps its signature and its `cache()`. It splits into:
  - the product part: `withCilFallback('catalog', () => loadProductCoreViaCil(...), () => <today's getProductBySku + mapProductDetail>)`;
  - the unchanged parts (stock, policies, free-shipping figure, bundle view), which keep calling what they call today. X6 and X7 switch some of them later.
- `CilProductBySku` runs with the catalog session of the URL brand. `null` means not found **or** another brand's product. That replaces `isInBrandSelection`, because the Store has only that brand's selection (X2-00 proves it).
- Shape: `attributes { __typename }`. `CIL_ATTRIBUTE_TYPENAME_TO_PRODUCT_TYPE` maps each `…Attributes` typename in `cil/schema/core.graphql` to its product type key (for example `McfCoffeeAttributes` → `mcf-coffee`; take every key from the seed's `product-types.ts`, never guess). Then the existing `PRODUCT_TYPE_SHAPE` gives the shape. An unknown typename → `CilSkip('unsupported_product')`.
- **Shape allowlist.** `CIL_PDP_SHAPES` starts empty. A shape is added only in the commit whose parity test for that shape is green (D7). A product whose shape is not in the set → `CilSkip('unsupported_product')`. `presetBundle` is never added: `getBundleView` needs a commercetools projection.
- `VariantView.recurring` ← `Product.recurringPrices(currency, country)` (X3). Until X3 is live this comes from the mock fixture.
- Variant selectors, attribute labels and info attributes: `options`, `selectedOptions`, `attributeLabels`, and the typed `attributes` of each variant. The rules in `lib/product/variant-config.ts` stay the only configuration; never copy them into the mapper.

### D6. Scan lookup (`/api/instore/scan`)

- The route keeps its validation (SKU pattern, 400) and its answers (404, the `ScanProduct` body).
- With `catalog` on: `getScanProductViaCil` runs `CilScanProduct` with the catalog session of the request's brand, then `mapCilScanProduct` (pure). It needs a parity test against `lib/mappers/scan-product.ts` for the same SKU.
- Stock stays as today until X6.
- **Do not change** `lib/ct/instore-scan.ts`; switch in the route (DX-18).

### D7. Parity (the core quality gate of this workstream)

1. **Fixture parity (unit tests).** For each SKU in the table below, record two fixtures:
   - the commercetools projection or search result the `lib/ct` path reads, using the mock-ct fixture generator or a read-only script, ids and SKUs only;
   - the CIL response, with `scripts/cil/record.mjs`.

   The test runs both mappers and expects `toEqual`, except for the fields listed as "sourced elsewhere" (stock until X6, policies until X7).

| Shape | SKU |
| --- | --- |
| pod | `MCF-POD-EMBER-10` |
| coffee | `MCF-COF-COLDBREW-250-WB` |
| machine | `MCF-MAC-VERTUO-BLA-M` |
| accessory | `MCF-ACC-TAMPER-SIL` |
| gift set | `MCF-GFT-STARTER` |
| drink | one Malva Drinks SKU from `seed/src/data/drinks.json` |
| ready-made drink | one `MCF-RD-*` SKU if it is a product page today |

2. **Live parity (script).** `storefront/scripts/cil/parity-catalog.mjs` calls the running app twice per case, with `CIL_DOMAINS=` and with `CIL_DOMAINS=catalog` (two dev servers on ports 3000 and 3001). It compares the JSON of `GET /api/search` for the shop scope, each root category, and two facet filters, per brand and market. Use the endpoint's existing response; read the route for its parameters. Product id sets and prices must be equal; order may differ only for `RELEVANCE`. It prints one line per case and exits 1 on any difference. The X8 rollout reuses it.

## 5. Tasks

- [x] **X2-00 Spike and seed (wave 1).**
  1. Write the seed step of D1, with tests in the seed package: `'brand-stores dry run plans two Stores'`, `'a second run reports 0 changes'`, `'b2c-retail-store is never touched'`.
  2. Run it live (dry run first) once Q-X-4 has no objection. If the run fails with 403, add the scope request to OA-X-e and continue with steps 3 to 8 using the unscoped session only, marking them partial.
  3. Write `experiments/cil/e13-brand-scope.mjs` (read-only; reads `storefront/.env.local`). For each brand × market (`malva-coffee`, `malva-drinks` × `en-US`, `en-CA`):
     - (a) Product Search with the app client, replicating `buildSearchRequest` for the shop scope (selection filter, price currency and country). Collect product id, en slug and the effective price in cents.
     - (b) A CIL session scoped to the brand Store, then `search(first: 100)`. Collect slug and price in cents with `toMinorUnits`.
     - Compare the slug sets and the prices.
     - Assert that no `MCF-MOD-*` SKU appears.
  4. In the same script:
     - `first: 101` and `first: 250`: accepted or refused? That sets `MAX_FIRST`.
     - `filter: { categorySlug: "coffee" }` (a root category): does the count equal Product Search with `categoriesSubTree`?
     - which `AttributeFilterInput.code` form filters `roast`;
     - `matchingVariants` with a filter on a variant attribute;
     - top-24 overlap for the queries `espresso`, `decaf`, `vertuo`, `milk`, `gift`.
  5. Check with a read-only query whether any price in the project has a `customerGroup`. Any → write `Q-X-<next>`, because DX-03 assumes none.
  6. Does a `search` facet expose categories? Answer Q-X-10.
  7. Save `plans/evidence/X2/e13-output.txt`. Answer Q-X-10 and Q-X-11 in `../QUESTIONS.md`, and tell the lead which defaults change.
  8. **Stop rule.** If the slug sets or prices differ for any brand × market and you cannot explain the difference by the seed, do not continue with X2-03 onwards. Write it up, and the lead decides between DX-04 and its fallback.

- [x] **X2-01 Brands registry and catalog sessions.** Append `cilStoreKey` (section 3) and write `lib/cil/catalog-session.ts`. **Merge this task on its own as soon as it passes, and do the same for X2-04:** Dev 4's X4 imports `withCatalogToken` and `mapCilProductSummary`.
  - Tests:
    - `'20 concurrent calls for one key mint once'`
    - `'a brand scope mints then scopes to the brand Store'`
    - `'the all scope is not scoped'`
    - `'a session is re-minted 600 s before expiry'`
    - `'a failed mint is not cached'`
    - `'an unauthenticated error re-mints and retries once'`
    - `'different markets use different sessions'`

- [ ] **X2-02 Documents.** (documents and codegen done; mock fixture recording waits for OA-X-c) Write the three documents of section 3 and run `npm run cil:codegen`. Record mock fixtures for each document with `scripts/cil/record.mjs` (shop, one category, one facet filter, one search query, per brand and market, plus the SKUs of D7).

- [x] **X2-03 `buildCilSearchVariables`** (D3). One test per table row, named after the row, for example `'avail=1 skips with unsupported_filter'`, `'page 5 with PAGE_SIZE 24 and MAX_FIRST 100 skips with beyond_max_first'`, `'page 2 asks for first 48'`.

- [x] **X2-04 `mapCilProductSummary`** (D4). First write the mapping table in evidence.
  - Tests:
    - `'the CIL summary equals the lib/ct summary for <each D7 SKU>'` (fixture parity)
    - `'id is the commercetools id, never the node id'`
    - `'prices are integer minor units'`

- [x] **X2-05 `mapCilFacets`.**
  - Tests:
    - `'only configured facets are shown, in configured order'`
    - `'selected options stay selected'`
    - `'a facet without options is hidden'` (match today's rule; read the current code)

- [x] **X2-06 Listing switch.** In `lib/listing/load.ts`, move today's bodies of `loadListing` and `loadCount` unchanged into `loadListingViaCt` and `loadCountViaCt` in the same file. The exported functions call `withCilFallback('catalog', viaCil, viaCt)`. `/api/search` follows automatically. Check: it calls `loadCount` or `loadListing`, never `searchProducts` directly. If it calls `searchProducts`, switch it the same way.
  - Tests:
    - `'with catalog off the listing makes no CIL call'`
    - `'with catalog on the listing uses CIL'`
    - `'avail=1 uses lib/ct even with catalog on'`
    - `'a CIL error falls back to lib/ct'`
    - `'the listing result shape is unchanged'` (snapshot of keys)

- [x] **X2-07 Category tree.** Follow the X2-00 outcome (Q-X-10).
  - If CIL can produce the brand's tree, write `getCategoryTreeViaCil` with a parity test against `getCategoryTree(locale, brand)`, then switch the caller.
  - Otherwise write in evidence "category tree stays on lib/ct" with the reason, and update the `ROUTE-MAP.md` row. Both outcomes close the task.

- [x] **X2-08 Product page core** (D5).
  - Write the typename table, then `mapCilProductDetail`, `CIL_PDP_SHAPES` and `loadProductCoreViaCil`, then switch `loadProductPage`.
  - Add one shape to `CIL_PDP_SHAPES` per commit, each with its green parity test `'the CIL product page equals the lib/ct product page for <shape>'`.
  - Also:
    - `'a preset bundle always uses lib/ct'`
    - `'an unknown attributes typename uses lib/ct'`
    - `'another brand's SKU is not found'` (fixture of a CIL `null`)
    - `'recurring prices come from Product.recurringPrices'`

- [x] **X2-09 Related strips.** In `lib/related.ts` switch `getRelatedProducts` and `getCompatibleCapsules` to the CIL search (same filters, same limits) behind `withCilFallback('catalog', …)`. Keep `getRelatedContext`.
  - Tests:
    - `'related products come from the same category through CIL'`
    - `'compatible capsules filter by the machine system through CIL'`

- [x] **X2-10 Scan lookup** (D6).
  - Tests:
    - `'a scanned SKU returns the same ScanProduct through CIL'`
    - `'an unknown SKU is 404 through CIL'`
    - `'an invalid code is 400 before any CIL call'`

- [ ] **X2-11 Live parity and browser recipe.** (script written and slug and price parity run live, see evidence; ctId parity and the browser recipe wait for OA-X-c and a deploy) Write `scripts/cil/parity-catalog.mjs` (D7 part 2), run it after OA-X-c, and save the output. Then the section 7 recipe.

## 6. Scenarios checklist

- [ ] Brands stay apart: `'another brand's SKU is not found'`, plus X2-00 evidence "no `MCF-MOD-*`, equal slug sets"
- [ ] Same prices: `'prices are integer minor units'` and the X2-11 parity output
- [ ] No invented cursors: `'page 2 asks for first 48'`, `'page 5 with PAGE_SIZE 24 and MAX_FIRST 100 skips with beyond_max_first'`
- [ ] Unsupported inputs fall back: `'avail=1 uses lib/ct even with catalog on'`
- [ ] Ids stay commercetools ids: `'id is the commercetools id, never the node id'`
- [ ] Product page parity per shape: one `'the CIL product page equals the lib/ct product page for <shape>'` per shape in `CIL_PDP_SHAPES`
- [ ] Bundles untouched: `'a preset bundle always uses lib/ct'`
- [ ] Switch off means no CIL: `'with catalog off the listing makes no CIL call'`

## 7. Browser recipe

With `CIL_DOMAINS=catalog`, live project, Chrome DevTools MCP, at 375 px and 1440 px:
1. `/malva-coffee/en-US/shop`: the grid, the facet sheet, sorting and page 2. Compare by eye with a second tab running `CIL_DOMAINS=` (same data, same order for non-relevance sorts).
2. `/malva-drinks/en-CA/shop`: drinks only.
3. A category page, a facet filter, `avail=1` (works through the fallback; the server log shows `cil_fallback` `unsupported_filter`).
4. A product page of each shape in `CIL_PDP_SHAPES`; a preset bundle page (the old path); a coffee SKU under `/malva-drinks/...` (404).
5. **`APP_MODE=instore`**: browse a category and scan a SKU in the scan dialog. Use the in-store recipe of workstream R for how to open it.
6. The console shows no errors and the network no failed requests. Save screenshots `X2-11-<page>-<width>.png`, the parity output and a README in `plans/evidence/X2/`.

## 8. Definition of done

- All tasks ticked with passing `npm run check`; `npm run build` passes; the seed package's `npm run check` passes.
- Section 6 ticked; Q-X-10 and Q-X-11 answered; `CIL_PDP_SHAPES` lists every shape with a green parity test and the README says which shapes stay on `lib/ct` and why.
- `ROUTE-MAP.md` rows for the listing, category tree, product page and scan reflect what was built.
- STATUS row `Ready for review`.
