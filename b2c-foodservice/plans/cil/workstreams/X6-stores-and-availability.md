<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED. -->

# Workstream X6: Stores, availability and stock from the extension

Read first:
- `../../JUNIOR-GUIDE.md`;
- `../ARCHITECTURE.md` (DX-06, DX-18, DX-19);
- `storefront/AGENTS.md` "Shell and pickers (workstream F)", "Multibrand" (stock bullets), "Product detail" (stock is read from inventory, never `variant.availability`);
- the files `storefront/lib/ct/channels.ts`, `storefront/lib/mappers/channel.ts`, `storefront/lib/ct/inventory.ts`, `storefront/lib/availability.ts`, `storefront/app/api/channels/route.ts`, `storefront/app/api/availability/route.ts`, `storefront/lib/shell-data.ts`;
- this whole file.

## 1. Header

| Field | Value |
| --- | --- |
| ID | X6 |
| Name | The store picker, the store pill, availability per store, product-page stock and scan stock read through CIL (`collectionStores`, `storeStock`) |
| Depends on | X0, X2 (product page and scan switch points), X3 (fields live after OA-X-c; mock before) |
| Developer | Dev 3 |
| Owner prerequisites | OA-X-c done for live runs |
| Estimated effort | 4 days |
| Branch | `cil/x6-stores-availability` |
| Commit format | `cil-x6: X6-nn <summary>` |

## 2. Goal and scope

With `CIL_DOMAINS` containing `stores`, these read stores and stock through CIL. The answers are identical to today's:
- `GET /api/channels`;
- `GET /api/availability`;
- the store part of `lib/shell-data.ts`;
- the stock part of the product page;
- the stock part of the scan answer.

Out of scope, staying on `lib/ct`:
- `PUT /api/session/store`;
- `getChannelByKey` in cart and checkout code;
- `cart-enrich.ts` (the cart's own stock read);
- `getBrandChannelId`;
- everything in the cart.

## 3. Design

### D1. One pure stock function for both paths

`lib/ct/inventory.ts` turns inventory entries into `VariantStock` and `SkuAvailability` inside its functions.
- Move that pure part, unchanged, into `lib/mappers/inventory.ts`:
  - `toVariantStock(entries, ctx): VariantStock`;
  - `toSkuAvailability(entries, stores, ctx): SkuAvailability`;
  - plus whatever helpers they need.
- Make `lib/ct/inventory.ts` call them. Its exported signatures and results must not change (DX-18): every existing test of `lib/ct/inventory.ts` must pass untouched.
- The CIL path builds the same entry shape from `MalvaStockEntry`:
  - `channelId: null` is the online entry;
  - `availableQuantity`, `restockableInDays`, `expectedDelivery` and `min/maxCartQuantity` map one to one.
  - Write `fromMalvaStockEntry(e)` in `lib/cil/mappers/stock.ts` (pure).
- The brand inventory channel (Malva Drinks) is a supply channel like the stores; keep today's rule for which channel counts as "online" for a brand (`getBrandChannelIds`). Read it and reuse it, do not re-implement it.

### D2. Stores

- `getCollectionStoresViaCil(country, locale)` in `lib/cil/stores.ts`:
  - runs `CilCollectionStores(country)` with `withCatalogToken('all', market, …)`;
  - parses each `json`;
  - calls the existing `mapChannel` (DX-19);
  - applies the same sort and filter as `getStoresForCountry`.
- Cache it with `cachedPublic` with the same kind and TTL `getStoresForCountry` uses. Read `lib/cache-keys.ts` `TTL` and reuse the kind with a `cil-` prefix in the key parts.
- Canada returns an empty list. The routes keep their own "no collection in Canada" logic.

### D3. Switch points

| Caller | Switch | File owner |
| --- | --- | --- |
| `app/api/channels/route.ts` | `withCilFallback('stores', viaCil, viaCt)` | Dev 3 |
| `app/api/availability/route.ts` | same | Dev 3 |
| `lib/shell-data.ts` (stores part) | same; it must still never throw | Dev 3 |
| `lib/pdp/load.ts` (stock part) | same | Dev 2 owns the file: send a small PR |
| `app/api/instore/scan/route.ts` (stock part) | same | Dev 2 owns the file: send a small PR |

Documents in `lib/cil/documents/stores.graphql`:
- `CilCollectionStores($country: String!)`;
- `CilStoreStock($skus: [String!]!)`. More than 50 SKUs → split into chunks of 50 in `lib/cil/stores.ts`.

## 4. Tasks

- [ ] **X6-01 Extract the pure stock functions** (D1). This is a pure refactor commit: no behaviour change, all existing tests green, plus new unit tests on the extracted functions named after today's rules, for example `'a store with zero stock is unavailable'`. Copy the rule names from `lib/availability.ts` tests.

- [ ] **X6-02 Documents, fixtures and mappers.** Record `CilCollectionStores` for US and CA, and `CilStoreStock` for:
  - a pod sold in every store;
  - a SKU out of stock in one store;
  - a Malva Drinks SKU.

  Write `fromMalvaStockEntry`. Tests:
  - `'the CIL store list equals the lib/ct store list for US'`
  - `'Canada has no stores'`
  - `'the CIL stock equals the lib/ct stock for <each recorded SKU>'` (feed both paths' recorded inputs through `toVariantStock`)

- [ ] **X6-03 Routes and shell.** Switch the three Dev 3 callers. Tests:
  - `'GET /api/channels answers the same body through CIL'`
  - `'GET /api/availability answers the same body through CIL'`
  - `'the shell still renders when the CIL store read fails'`
  - `'with stores off no CIL call is made'`

- [ ] **X6-04 Product page and scan stock** (PRs to Dev 2's files). Tests:
  - `'the product page stock comes from storeStock when stores is on'`
  - `'scan stock comes from storeStock when stores is on'`

- [ ] **X6-05 Live check.** Extend `scripts/cil/parity-catalog.mjs` (or write `parity-stores.mjs`) to compare `GET /api/channels?country=US` and `GET /api/availability?sku=<3 SKUs>` between `CIL_DOMAINS=` and `CIL_DOMAINS=stores`. Save the output.

- [ ] **X6-06 Browser recipe** (section 6) and evidence.

## 5. Scenarios checklist

- [ ] Same stores: `'the CIL store list equals the lib/ct store list for US'`, `'Canada has no stores'`
- [ ] Same stock rules: `'the CIL stock equals the lib/ct stock for <each recorded SKU>'`
- [ ] Shell never breaks: `'the shell still renders when the CIL store read fails'`
- [ ] Switch off means no CIL: `'with stores off no CIL call is made'`

## 6. Browser recipe

With `CIL_DOMAINS=catalog,stores`, live, at 375 px and 1440 px:
1. Open the store picker on `/malva-coffee/en-US`: six NYC stores, the same order, hours and "ready in" figure as with the switch off.
2. A product page: the collect chips show each store's availability. Pick a store; the pill updates.
3. `/malva-coffee/en-CA`: no store pill, no collect UI.
4. `APP_MODE=instore`: scan a SKU; the stock line matches the switch-off run.

Save screenshots and a README in `plans/evidence/X6/`.

## 7. Definition of done

All tasks ticked; X6-01 left every old test green; section 5 ticked; STATUS `Ready for review`.
