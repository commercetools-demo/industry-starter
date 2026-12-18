<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED. -->

# Workstream X4: Saved items through CIL

Read first:
- `../../JUNIOR-GUIDE.md`;
- `../ARCHITECTURE.md` (DX-07, DX-12, DX-13);
- `storefront/AGENTS.md` "Account area (workstream L)";
- the files `storefront/app/api/shopping-lists/route.ts`, `storefront/lib/ct/shopping-lists.ts`, `storefront/lib/account/saved.ts` (`loadSavedList`), `storefront/hooks/useSavedItems.ts`, `storefront/hooks/useSavedList.ts`, `storefront/components/product/SaveButton.tsx`, `storefront/components/account/SavedTab.tsx`;
- this whole file.

Load `commercetools-integration-layer` and `commercetools-storefront`.

## 1. Header

| Field | Value |
| --- | --- |
| ID | X4 |
| Name | Saved items: read the list, save one product, remove a product through CIL; merge and save-from-bag stay |
| Depends on | X0, X1-03 (`getShopperToken`), X2-01 (`withCatalogToken`), X2-04 (`mapCilProductSummary`), X3-03 and X3-04 (`Product.ctId`, `Product.variantRefs`). X4-00 to X4-02 need none of them. Build against the mock until X3 is pushed |
| Developer | Dev 4 (spike X4-00 in wave 1) |
| Owner prerequisites | none |
| Estimated effort | 4 days |
| Branch | `cil/x4-shopping-lists` |
| Commit format | `cil-x4: X4-nn <summary>` |

## 2. Goal and scope

**Goal.** With `CIL_DOMAINS` containing `session` and `lists`, a signed-in customer's saved items are read, added one at a time and removed through CIL, with the same responses as today. Everything else falls back.

**The id gap you must handle.**
- The app's saved items are keyed by **commercetools product id** and **integer variant id** (`SavedItem { productId, variantId, lineItemId, addedAt, name, product }`).
- CIL's `ShoppingListLine` has only `id` (an opaque node id), `sku`, `productName`, `quantity`, `unitPrice` and `addedAt`. `addToShoppingList(listId, sku, quantity)` takes a SKU.
- The bridge is the catalog: `product(sku:) { ctId variantRefs { sku variantId } }` (X3).

| Request | Path after X4 |
| --- | --- |
| `GET /api/shopping-lists` and `?view=ids` | CIL |
| `POST { productId, variantId?, sku }` (one product, with the new optional `sku`) | CIL |
| `POST { productId, variantId? }` without `sku` (an old client) | `lib/ct` (`CilSkip('unsupported_input')`) |
| `POST { merge: [...] }`, `POST { fromCart: true }` | `lib/ct`: up to 250 product ids, and CIL has no batch add |
| `DELETE ?productId=` | CIL |

Out of scope: `POST /api/shopping-lists/add-to-cart` (it writes the cart, which stays), the guest heart list in `sessionStorage`, and list sharing.

## 3. Design

### D1. Which list

- `CilSavedLists` = `query { shoppingLists { id name lineCount lines { id sku productName addedAt } } }` with the shopper token.
- No list: `list: null` for a read. The first add creates it with `createShoppingList(input: { name: "Saved items" })`, the name `lib/ct/shopping-lists.ts` uses.
- Exactly one list: use it.
- More than one list: `CilSkip('unsupported_input')`, because the `lib/ct` path picks "the first by customer" and we must not disagree with it.
- `SavedList.version`: CIL has no version. Return `0`. `useSavedItems` uses it only for its optimistic copy (`data?.list?.version ?? 0`); check that this is still true before you rely on it.
- `SavedItem.lineItemId`: return the CIL line `id`. It is opaque and used by nothing on the client (the optimistic copy sets `''`). **Never** send it to a `lib/ct` function.

### D2. Cards and ids

- For every distinct SKU, run `CilSavedCard` = `product(sku: $sku) { ctId variantRefs { sku variantId } …the fields mapCilProductSummary needs }`. Use the catalog session `all` for the shopper's market (`withCatalogToken('all', market, …)`), because a saved product can be of either brand.
- Run the card reads with at most 8 at a time. A list holds at most 250 lines.
- Reuse X2's `mapCilProductSummary` for `product`.
- `productId` = `ctId`. `variantId` = the `variantId` whose `sku` equals the line's SKU. If no product is found for a SKU (deleted or unpublished), there is no `productId` to return, so **skip the line** and log `{ evt: 'cil_saved_orphan' }` without the SKU. Write `Q-X-<next>` if the `lib/ct` path shows such lines instead, so the behaviour can be aligned.
- `name` = `productName` (the list's own copy, as the type comment says).
- Order: newest first by `addedAt`, sorted by us (Q-X-13). De-duplicate by `productId`, keeping the newest.
- `view=ids` needs `productId` and `variantId`, so it also runs the card reads, selecting only `ctId variantRefs`. Write it as a separate small document `CilSavedIds`.

### D3. Add one product

1. `SaveButton` (through `useSavedItems`) also sends the SKU of the shown variant: an additive, optional `sku` field. Older clients without it still work through `lib/ct`.
2. The route validates `sku` with the app's SKU pattern (the one `lib/ct/inventory.ts` `assertValidSku` uses).
3. CIL path:
   - read the card for `sku`; `ctId` must equal `productId`, else `422 validation_failed`, and nothing is written;
   - read the list (D1); if it already has `MAX_LIST_LINES` lines, answer `409 list_full` without a write;
   - if the product is already saved, do nothing (today's rule is "duplicates are ignored"; read `addProducts` to confirm);
   - otherwise `addToShoppingList(listId, sku, 1)`.
4. A `userErrors` entry → `userErrorToApp`. A `CilError` → 503 (write, DX-13).

### D4. Remove

Read the list and the card ids (D2), then `removeShoppingListLine(input: { listId, lineId })` for every line whose `productId` matches. Usually that is one line. A product that is not saved changes nothing (today's rule).

### D5. Files

| File | Content |
| --- | --- |
| `lib/cil/documents/lists.graphql` | `CilSavedLists`, `CilSavedCard`, `CilSavedIds`, `CilCreateSavedList`, `CilAddSavedLine`, `CilRemoveSavedLine` |
| `lib/cil/lists.ts` (server-only) | `loadSavedListViaCil(market, { withProducts })`, `saveProductViaCil(input)`, `removeProductViaCil(productId)` |
| `lib/cil/mappers/saved-list.ts` (pure) | `mapCilSavedList(lists, cards): SavedList \| null` |
| `app/api/shopping-lists/route.ts` | each handler wraps its existing body as the legacy function of `withCilFallback('lists', …)`. Writes pass `{ write: true }` |
| `hooks/useSavedItems.ts`, `components/product/SaveButton.tsx` | send `sku` (additive) |

## 4. Tasks

- [ ] **X4-00 Spike (wave 1).** `experiments/cil/e14-lists.mjs`, as Noah, on his own list. Clean up what you add.
  1. `shoppingLists` shape and order.
  2. Add a SKU that is already on the list: second line or higher quantity? (Q-X-13)
  3. `addToShoppingList` of an unknown SKU: which `userErrors` code?
  4. `removeShoppingListLine` of a line id from another list: which code?
  5. Does `createShoppingList` fail or create a second list when one exists?

  Save `plans/evidence/X4/e14-output.txt`, answer Q-X-13, and adjust D1 to D4 with the lead if needed.

- [ ] **X4-01 Documents and fixtures.** Write the documents (D5) and record fixtures:
  - an empty customer (no list);
  - Noah (3 lines);
  - one line whose product is gone (use a fixture you edit by hand, and label it in the file name).

- [ ] **X4-02 Client sends `sku`.** Add `sku` to the POST body in `useSavedItems` (and `SaveButton` if it builds the body).
  - Tests:
    - `'the save button sends the SKU of the shown variant'`
    - `'the POST body stays valid without sku'` (route test, legacy path)

- [ ] **X4-03 Mapper.** `mapCilSavedList`.
  - Tests:
    - `'items are newest first'`
    - `'productId is the commercetools id and variantId the integer variant id'`
    - `'a line without a product is skipped'`
    - `'two lines of one product keep the newest'`
    - `'version is 0'`

- [ ] **X4-04 Reads.** Implement `loadSavedListViaCil` and switch the GET.
  - Tests:
    - `'GET with lists on reads through CIL'`
    - `'GET without a CIL session falls back to lib/ct'`
    - `'GET with two lists falls back to lib/ct'`
    - `'view=ids makes no full card read'`
    - `'a CIL error on GET falls back once'`

- [ ] **X4-05 Writes.** Implement `saveProductViaCil` and `removeProductViaCil`, then switch POST (single) and DELETE.
  - Tests:
    - `'save with sku adds through CIL'`
    - `'save creates the list first when there is none'`
    - `'save of a SKU of another product is 422 and writes nothing'`
    - `'save on a full list is 409 list_full and writes nothing'`
    - `'merge always uses lib/ct'`
    - `'fromCart always uses lib/ct'`
    - `'remove deletes every line of the product'`
    - `'a CIL error on a write answers 503 and never runs lib/ct'`

- [ ] **X4-06 Browser recipe** (section 6) and evidence.

## 5. Scenarios checklist

- [ ] Same list as before: `'items are newest first'`, `'productId is the commercetools id and variantId the integer variant id'`
- [ ] Bad input never writes: `'save of a SKU of another product is 422 and writes nothing'`
- [ ] Limits kept: `'save on a full list is 409 list_full and writes nothing'`
- [ ] Old clients keep working: `'the POST body stays valid without sku'`
- [ ] No session, no CIL: `'GET without a CIL session falls back to lib/ct'`
- [ ] Writes never run twice: `'a CIL error on a write answers 503 and never runs lib/ct'`

## 6. Browser recipe

With `CIL_DOMAINS=session,catalog,lists`, live, signed in as a demo customer, at 375 px and 1440 px:
1. Heart a product on a listing and on a product page. The heart fills. The network shows `POST /api/shopping-lists` 200, and the server log shows `cil_call` `CilAddSavedLine`.
2. Open the Saved tab. The product is first, with the right price for the market.
3. Un-heart it. It disappears from the tab.
4. Sign out, heart two products as a guest, then sign in. The guest hearts are merged (through `lib/ct`; the log shows `cil_fallback` `unsupported_input`).
5. Switch to Canada. The Saved tab shows CAD prices.
6. With `CIL_DOMAINS=` everything behaves the same.

Save screenshots and a README in `plans/evidence/X4/`.

## 7. Definition of done

All tasks ticked with passing `npm run check`; section 5 ticked; Q-X-13 answered; ROUTE-MAP rows match what was built; STATUS `Ready for review`.
