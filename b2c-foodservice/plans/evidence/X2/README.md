<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED. -->

# X2 catalog: evidence

Branch `cil/x2-catalog`. With `CIL_DOMAINS` empty nothing changes: every path below starts with `withCilFallback('catalog', cil, legacy)`.

## What is switched

| Task | Code | Behaviour |
| --- | --- | --- |
| X2-01 | `lib/cil/catalog-session.ts`, `lib/brands.ts` `cilStoreKey` | Anonymous session per brand and market, scoped to the brand Store; the scope call returns the new token |
| X2-03 | `lib/cil/catalog/search-variables.ts` | Listing params to `search` variables; `avail=1`, non-plain facets, sort `rating`, pages beyond `first` 100 skip |
| X2-04 | `lib/mappers/cil-projection.ts`, `lib/cil/catalog/product-summary.ts` | A CIL product becomes a projection-shaped object and runs the same `mapProductSummary`; parity is structural |
| X2-05 | `lib/cil/catalog/facets.ts` | Only the 8 plain-attribute facets (Q-X-17 c) |
| X2-06 | `lib/listing/load.ts` `loadListing`, `loadCount` | Today's body is `loadListingViaCt`; `/api/search` calls these two |
| X2-07 | none | The category tree stays on `lib/ct` (Q-X-10); `ROUTE-MAP.md` updated |
| X2-08 | `lib/cil/catalog/product.ts`, `lib/pdp/load.ts` | `product(sku:)` for the shapes in `CIL_PDP_SHAPES` (pods, coffee, machine); bundles, ready drinks and unknown product types use `lib/ct` |
| X2-09 | `lib/related.ts` | Related products and compatible capsules through the CIL search |
| X2-10 | none | `getScanProduct` goes through `loadProductPage`, so it follows X2-08 |

## Decisions that differ from the plan text

- **Shape comes from `attributes.productTypeKey`**, not from a typename table. The key is the same string the existing `PRODUCT_TYPE_SHAPE` uses, so no second map exists.
- **Variant ids** are the commercetools ids from `Product.variantRefs` (X3). CIL lists the default variant first, which need not be the master, so the adapter orders by id. A product with a variant that has no ref uses `lib/ct`; this is also what happens until the extension is live.
- **Stock** on the product page stays on `lib/ct` until X6.
- **Chosen collection store** on a listing or strip request uses `lib/ct` (Q-X-19).
- **Brand scoping** on the product page: a CIL `null` is "not found or another brand's product", replacing `isInBrandSelection`.

## Evidence

- `e13-output.txt` to `e14b-output.txt`: spikes (brand Stores, scope token, `priceMin: 0`, categories, raw attributes, discount shape).
- `parity-output.txt`: `node scripts/cil/parity-catalog.mjs`, live, read-only. For all four brand x market pairs the slug sets and the payable prices of CIL (Store-scoped session, `priceMin: 0`) equal Product Search. `ctId` parity is "not live yet".
- Tests: `lib/cil/catalog/*.test.ts`, `lib/listing/load-cil.test.ts`, `lib/related-cil.test.ts`, per-shape parity in `lib/cil/catalog/product.test.ts` (`mapProductDetail` on both projections, `toEqual`).

## Not done (needs the owner or a deploy)

- X2-02 mock fixtures and the live run of the product page: need `Product.ctId`, `ratingStats`, `variantRefs`, `recurringPrices` from the extension schema (OA-X-c, X3).
- X2-11: `ctId` parity and the browser recipe (section 7), after OA-X-c.
- Q-X-18 (no `metaTitle` in CIL), Q-X-19 (store-chosen requests fall back).
