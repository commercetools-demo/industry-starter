<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED. -->

# Route map: what happens to every route and page loader

Legend for "After":
- **CIL core**: served by the CIL core schema.
- **CIL ext**: served by our `malva` extension through CIL (X3).
- **Stays**: keeps running on `lib/ct`, and the "Why" column names the exact missing schema field or behaviour.
- **Stays + companion**: keeps running on `lib/ct` and also manages the shopper's CIL session (X1).
- **Unchanged**: out of scope; do not touch.

A CIL row always keeps its `lib/ct` path as a fallback behind the domain switch (DX-05, DX-12, DX-13). The URL, the methods and the request and response bodies of every route stay the same (DX-01).

## Route Handlers (`storefront/app/api`)

| Route | Methods | Use case | After | Domain switch | Workstream | What CIL provides, or why it stays |
| --- | --- | --- | --- | --- | --- | --- |
| `/api/search` | GET | A1 | CIL core | `catalog` | X2 | `search(first, filter, sort, query)` with `facets`. `avail=1` and pages beyond `MAX_FIRST` stay: `ProductFilter` has no availability field (DX-11) |
| `/api/instore/scan` | GET | C3 | CIL core + CIL ext | `catalog`, `stores` | X2, X6 | `product(sku:)` (unknown SKU returns `null`, e01); per-store stock from `storeStock` |
| `/api/channels` | GET | C2 | CIL ext | `stores` | X6 | `collectionStores(country)`. The core `Store` type has only `key`, `name`, `countries`, `languages` and there is no store or channel query |
| `/api/availability` | GET | C2 | CIL ext | `stores` | X6 | `storeStock(skus)`. Core `Availability` is only `inStock` and `quantity`, with no store dimension |
| `/api/session/store` | PUT | C2 | Unchanged | none | none | Writes the app's own `collectionStoreKey` preference. A CIL session scope means something else (store assortment and prices), so it is not used for this |
| `/api/recurrence-policies` | GET | C1 | CIL ext | `subscriptions` | X7 | `recurrencePolicies`. The core schema has no `RecurrencePolicy` type |
| `/api/recurring-orders` | GET | C1 | CIL ext | `subscriptions` | X7 | `me { subscriptions }` (entity field on `Customer`). Falls back without a shopper session (DX-12) |
| `/api/recurring-orders/[id]` | GET | C1 | CIL ext | `subscriptions` | X7 | `me { subscriptions }`, filtered by id on our server. Unknown and foreign ids stay the same 404 |
| `/api/recurring-orders/[id]` | PUT | C1 | Stays | none | none | No mutation for pause, resume, cancel, skip or set interval exists, and extension mutations are forbidden (DX-06) |
| `/api/reviews` | GET (product pages) | D1 | CIL ext | `reviews` | X7 | `productReviews(productId, offset, limit, sort)` and `Product.ratingStats`. The `mine` marker stays on `lib/ct` `findMyReview` (customer-scoped, and writes stay) |
| `/api/reviews?mine=1` | GET | D1 | Stays | none | none | Customer-scoped read paired with writes that stay. There is no `Review` type in the core schema |
| `/api/reviews` | POST | D1 | Stays | none | none | No review mutation exists and extension mutations are forbidden (DX-06). The isolated review client (D-027) stays |
| `/api/reviews/[id]` | PATCH, DELETE | D1 | Stays | none | none | Same as POST |
| `/api/shopping-lists` | GET, DELETE, POST with one product | B4 | CIL core + CIL ext | `lists` | X4 (built) | `shoppingLists`, `createShoppingList`, `addToShoppingList(listId, sku)`, `removeShoppingListLine`. Product ids and variant ids come from `Product.ctId` and `Product.variantRefs`, because `ShoppingListLine` has only `id`, `sku`, `productName`, `quantity`, `unitPrice` and `addedAt`. The single add needs the optional `sku` the save button sends (X4-02) |
| `/api/shopping-lists` | POST `{ merge }`, POST `{ fromCart }`, POST without `sku` | B4 | Stays | none | none | Up to 250 product ids at once, and CIL has no batch add (`addToShoppingList` takes one SKU). The input carries product ids, not SKUs |
| `/api/shopping-lists/add-to-cart` | POST | B4 | Stays | none | none | Writes cart lines, and the cart stays (see `/api/cart/lines`) |
| `/api/account/profile` | PATCH with names only | B2 | CIL core | `account` | X5 | `updateProfile(input: { firstName, lastName })`; the answer's profile is then read as today |
| `/api/account/profile` | GET; PATCH with `phone` or `defaultShippingAddressId` | B2 | Stays | none | none | `AccountProfile.defaultShippingAddressId` is a commercetools address id, but CIL's `SavedAddress.id` is an opaque node id. `UpdateProfileInput` has only `firstName` and `lastName`, and `AddressBookInput` has no `phone` |
| `/api/account/password` | POST | B2 | CIL core | `account` | X5 | `changePassword(currentPassword, newPassword)`; `INVALID_CURRENT_PASSWORD`. The password policy and the 5-per-10-minutes limit stay in the route |
| `/api/account/addresses`, `/api/account/addresses/[id]` | GET, POST, PATCH, DELETE | B2 | Stays | none | none | `AddressBookInput` has `name` (one field) and no `phone`, but the app stores `firstName`, `lastName` and `phone`. Confirmation (`address_needs_confirmation`) and default promotion are app policy |
| `/api/account/delete` | POST | B2 | Stays | none | none | No `deleteAccount` mutation |
| `/api/account/payment-methods`, `…/[id]`, `…/[id]/default` | GET, DELETE, PUT | B3 | Stays | none | none | No `Customer.paymentMethods`. Root `paymentMethods` returned `[]` and describes the project's accepted methods, not saved cards |
| `/api/account/summary` | GET | B2 | Unchanged | none | none | Combines order and subscription counts, and orders stay |
| `/api/auth/login` | POST | B1 | Stays + companion | `session` | X1 | Platform `login` with `MergeWithExistingCustomerCart` stays (the cart stays). Then the CIL password grant sets `malva-cil` |
| `/api/auth/demo-login` | POST | B1 | Stays + companion | `session` | X1 | Same as login, with the server-side demo mapping |
| `/api/auth/register` | POST | B1 | Stays + companion | `session` | X1 | The app creates a verified customer (D-032). `RegisterInput` is only `firstName`, `lastName`, `email`, `password` and does not sign in. Then the companion session |
| `/api/auth/logout` | POST | B1 | Stays + companion | `session` | X1 | Also `DELETE /session` (best effort) and deletes `malva-cil` |
| `/api/auth/me` | GET | B1 | Unchanged | none | none | Reads `malva-session` |
| `/api/auth/demo-customers` | GET | B1 | Unchanged | none | none | Static server list |
| `/api/session/market` | PUT | C5 | Stays + companion | `session` | X1 | `rebuildCart` carry-over and `droppedLines` stay: a CA/CAD session sees an empty cart (e03). Then `PATCH /session` on the shopper session |
| `/api/cart`, `/api/cart/count`, `/api/cart/lines`, `/api/cart/lines/[lineId]`, `/api/cart/bundles` | all | A2, C4 | Stays | none | none | `AddCartLineInput` has only `sku`, `quantity`, `distributionChannelIdOverride`, so there is no `custom`, `supplyChannel` or `recurrenceInfo`. `UpdateCartLineCustomFieldsInput` has only `lineId`. No stock cap (quantity 5000 accepted, e03). Revisit in X9-A |
| `/api/checkout`, `/api/checkout/pickup`, `/api/checkout/session`, `/api/checkout/complete` | all | A3 | Stays | none | none | `beginPayment` answered `CHECKOUT_NOT_CONFIGURED` (no routing rule). The per-group clone carts are not the session's active cart. `Cart.custom` cannot hold the pickup person. Revisit in X9-B |
| `/api/orders` | GET | A4 | Stays | none | none | `OrderListItem` has no `lines` and no workflow `state`, but `OrderCard` reads `lines`, `collect`, `status`, `hasShip` and `hasCollect`. Revisit in X9-C |
| `/api/orders/[id]` | GET | A4 | Stays | none | none | `OrderLine` has no `key` (bundle grouping) and no supply channel (`storeName`, `collect[]`). Guest orders are read by id after the hosted Checkout |
| `/api/orders/[id]/reorder` | POST | A4 | Stays | none | none | Not measured: whether `reorder` copies line custom fields, supply channel, `recurrenceInfo` and `externalPrice`. Bundles and drink modifiers need app rules. Spike in X9-D |
| `/api/orders/[id]/returns` | POST | A4 | Stays | none | none | `requestReturn` window and quantity rules are not measured. `ReturnLine` has `sku` but no line id. Spike in X9-D |
| `/api/preset-bundles/[sku]` | GET | C4 | Stays | none | none | Reads a custom object and prices each preset per market. No counterpart, and its add path is the cart |
| `/api/assistant/*` | all | (excluded) | Unchanged | none | none | Not assessed (owner decision) |
| `/api/contact`, `/api/newsletter`, `/api/faq-feedback` | POST | (excluded) | Unchanged | none | none | Not assessed |
| `/api/gate`, `/api/tracker/[...path]`, `/api/dev/session`, `/api/health`, `/api/[...rest]` | all | (excluded) | Unchanged | none | none | Demo and ops plumbing |

## Page loaders and server helpers

Pages are Server Components and call these helpers directly, without a route. They follow the same switches.

| Helper | Used by | After | Workstream | Note |
| --- | --- | --- | --- | --- |
| `lib/listing/load.ts` `loadListing`, `loadCount` | category, shop and search pages, `/api/search` | CIL core | X2 | Branches on `cilEnabled('catalog')`; `avail=1` stays |
| `lib/ct/categories.ts` and `lib/category-tree.ts` (brand tree) | header mega menu, listing breadcrumbs | Stays (X2-07, Q-X-10 answered: CIL `search` has no category facet and `categories` is not a tree call) | X2 | Today it uses a `categoriesSubTree` facet on Product Search scoped by selection. The CIL listing, product page and strips read this tree from `lib/ct` for category ids, names and breadcrumbs |
| `lib/pdp/load.ts` `loadProductPage` | product page | CIL core for the product (only for shapes in `CIL_PDP_SHAPES`, X2-08); CIL ext for recurring prices, ratings and stock (X6) | X2, X6 | A preset bundle and any shape whose parity test is not green use `lib/ct` for the whole page (`getBundleView` needs a commercetools projection). Recurrence policies stay on `getRecurrencePolicyByKey` until X7. The free-shipping figure (`getFreeShippingThreshold`) stays |
| `lib/related.ts` `getRelatedProducts`, `getCompatibleCapsules` | product page strips | CIL core | X2 | Through the X2 search function |
| `lib/ct/home-products.ts` `getProductSummaryByKey` | home page | Stays | none | The home page names products by key, but `Query.product` takes only `id`, `sku` or `slug`, and `ProductFilter` has no key field |
| `lib/shell-data.ts` (stores part) | every page (store pill) | CIL ext | X6 | Through `getCollectionStores` |
| `lib/ct/instore-scan.ts` `getScanProduct` | in-store scan | CIL core + CIL ext | X2, X6 | X2-10: `getScanProduct` is unchanged and already goes through `loadProductPage`, so it follows the X2-08 switch (SKU, price, attributes). Its stock stays on `lib/ct` until X6 |
| `lib/account/load-order.ts` | order pages | Stays | none | Orders stay |
| Account pages: saved items, profile, subscriptions | account area | as their routes above | X4, X5, X7 | Same fallback rules |

## Counting

- **Moves to CIL core:** search and listing, product page core, related strips, scan lookup, saved items (read, single add, remove), profile name change, password change.
- **Moves to CIL ext:** store list, availability, product-page stock, scan stock, ratings, public review pages, recurrence policies, subscription list, commercetools product ids.
- **Stays + companion:** login, demo login, registration, logout, market switch.
- **Stays:** cart (5 routes), checkout (4), orders (4), preset bundles, addresses, deletion, saved cards, recurring-order changes, review writes and own reviews, add-to-cart from saved items, home product strips.
