# X4 saved items through CIL: evidence

Switch: `CIL_DOMAINS=session,catalog,lists`. Live project `spec-test-b2c-food`, demo customer `mcf-customer-noah`, driven by `storefront/scripts/cil/live-lists.mjs` (status and shapes only).

## What was built
- `lib/cil/lists.ts` (read, save, remove), `lib/cil/mappers/saved-list.ts`, `lib/cil/documents/lists.graphql`.
- `/api/shopping-lists` GET, POST (one product with a `sku`) and DELETE go through `withCilFallback('lists', ...)`. Merge, from-cart and a POST without a SKU stay on `lib/ct`.
- The save button sends the SKU of the shown variant (`SaveButton`, `ProductCard`, `Gallery`, `useSavedItems`).

## Live result
| Step | Result |
| --- | --- |
| Save with the SKU of another product | 422, nothing written |
| Save | 200, one item, product id and variant id correct |
| Save again | 200, still one item (the second add is skipped, see Q-X-13) |
| Read with cards | 200, card with price |
| Read ids only | 200, no card |
| Merge (stays on lib/ct) | 200 |
| Remove | 200, empty list |

## Finding
The first live run failed: the extension's fields that read a product (`variantRefs`, `ratingStats`, `recurringPrices`) crashed inside the CIL sandbox with "Unexpected error." because the batching code used `queueMicrotask`, which the sandbox does not have. Unit tests ran in Node and could not see it. Fixed with `Promise.resolve().then`, pushed as extension revision 3, and a smoke check for `variantRefs` was added.

## Checks
Unit: route tests (24), `lib/cil/lists.test.ts` (19), `SaveButton.test.tsx` (2).
