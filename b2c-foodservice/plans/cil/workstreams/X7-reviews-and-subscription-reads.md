<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED. -->

# Workstream X7: Review pages, rating stats, recurrence policies and the subscription list from the extension

Read first:
- `../../JUNIOR-GUIDE.md`;
- `../ARCHITECTURE.md` (DX-06, DX-12, DX-19);
- `storefront/AGENTS.md` "Reviews and ratings (workstream M)" and "Subscriptions (workstream N)";
- the files `storefront/app/api/reviews/route.ts`, `storefront/lib/ct/reviews.ts`, `storefront/lib/mappers/review.ts`, `storefront/app/api/recurrence-policies/route.ts`, `storefront/lib/mappers/recurrence-policy.ts`, `storefront/app/api/recurring-orders/route.ts`, `storefront/app/api/recurring-orders/[id]/route.ts`, `storefront/lib/ct/recurring-orders.ts`, `storefront/lib/mappers/recurring-order.ts`;
- this whole file.

## 1. Header

| Field | Value |
| --- | --- |
| ID | X7 |
| Name | Reads through the extension: public review pages, rating stats (product page and cards), recurrence policies, the signed-in customer's subscription list and one subscription |
| Depends on | X0, X1-03, X2 (rating stats arrive with the catalog mapping), X3 (fields live after OA-X-c; mock before) |
| Developer | Dev 4 (rating parity with Dev 2) |
| Owner prerequisites | OA-X-c done for live runs |
| Estimated effort | 5 days |
| Branch | `cil/x7-reviews-subscriptions` |
| Commit format | `cil-x7: X7-nn <summary>` |

## 2. Goal and scope

| Read | Domain switch | CIL source |
| --- | --- | --- |
| `GET /api/reviews?productId=…` (the page of reviews) | `reviews` | `productReviews(productId, offset, limit: 5, sort)` |
| Rating stats on the product page and the cards | `catalog` (X2 maps them) | `Product.ratingStats`. X7 only proves parity |
| `GET /api/recurrence-policies?locale=` and the product page's `getRecurrencePolicyByKey` | `subscriptions` | `recurrencePolicies` |
| `GET /api/recurring-orders` and `GET /api/recurring-orders/[id]` | `subscriptions` | `me { subscriptions { id json } }` (shopper token) |

**Stays, unchanged:**
- the `mine` field of the reviews answer (`findMyReview` with the session's `customerId`);
- `?mine=1`;
- every review write and the isolated review client (D-027);
- `PUT /api/recurring-orders/[id]` (pause, resume, cancel, skip, set interval);
- `listPendingSubscriptions` (it reads orders, and orders stay).

## 3. Design

- **Reviews page.**
  - The route keeps its validation and its product existence check, exactly as today.
  - Only the call that reads the page (`listProductReviews`) is wrapped in `withCilFallback('reviews', …)`.
  - The CIL branch runs `CilProductReviews` with `withCatalogToken('all', market, …)`, because reviews are public, and maps `sort` to `NEWEST | HIGHEST | LOWEST`.
  - It parses each record's `json` and calls the existing review mapper.
  - It builds `ReviewPage { reviews, total, page, pageSize: 5, hasMore }` the way the route does today. Read the route; the arithmetic must be identical.
  - The existing key-list test ("responses never carry an email or customer id") must pass on the CIL path too. Add the same test for the CIL branch.
- **Policies.** `getRecurrencePoliciesViaCil(locale)`: CIL `recurrencePolicies`, parse, existing mapper, same filtering and order as today. Cache with `cachedPublic` under the same kind and TTL as today (5 minutes per AGENTS.md). The product page's `getRecurrencePolicyByKey` is answered from that cached list.
- **Subscriptions.**
  - `listSubscriptionsViaCil(locale)` runs `CilMySubscriptions` with `getShopperToken()`, parses each `json` and calls `mapRecurringOrder` with the same arguments the route passes today.
  - The `[id]` GET filters that list by id. Unknown and foreign ids answer the same 404 as today: the list only ever holds the shopper's own subscriptions.
  - Never cached on the server (AGENTS.md rule for subscriptions).
- **Rating parity.** With Dev 2, add the product-page and card parity assertions for `ratingStats` to X2's fixture parity tests: the average with the same rounding (`roundRating`), the count and the distribution.

Documents in `lib/cil/documents/reviews.graphql` (`CilProductReviews`) and `lib/cil/documents/subscriptions.graphql` (`CilRecurrencePolicies`, `CilMySubscriptions`).

## 4. Tasks

- [ ] **X7-01 Documents and fixtures.** Record:
  - one product with more than 5 reviews, pages 1 and 2, all three sorts;
  - a product with no reviews;
  - the policies;
  - Noah's subscriptions (he has one recurring order, e05);
  - a demo customer without subscriptions.

- [ ] **X7-02 Reviews page.** Tests:
  - `'the CIL review page equals the lib/ct review page for page 1 and 2'`
  - `'every sort maps to the same order as lib/ct'`
  - `'a CIL review answer carries no email and no customer id'` (key list)
  - `'mine still comes from lib/ct'`
  - `'with reviews off no CIL call is made'`
  - `'a CIL error falls back to lib/ct'`

- [ ] **X7-03 Rating parity** (with Dev 2): `'rating stats from CIL equal rating stats from lib/ct'` on the product page and on a card.

- [ ] **X7-04 Policies.** Tests:
  - `'the CIL policies equal the lib/ct policies'`
  - `'getRecurrencePolicyByKey answers from the CIL list'`
  - `'an unknown key is null'`

- [ ] **X7-05 Subscriptions.** Tests:
  - `'the CIL subscription list equals the lib/ct list for Noah'`
  - `'a customer without subscriptions gets an empty list'`
  - `'GET [id] of a foreign id is 404 through CIL'`
  - `'without a CIL session the list uses lib/ct'`
  - `'PUT [id] never calls CIL'`

- [ ] **X7-06 Browser recipe** (section 6) and evidence.

## 5. Scenarios checklist

- [ ] Same reviews: `'the CIL review page equals the lib/ct review page for page 1 and 2'`
- [ ] No personal data in public reads: `'a CIL review answer carries no email and no customer id'`
- [ ] Same subscriptions, only the shopper's: `'the CIL subscription list equals the lib/ct list for Noah'`, `'GET [id] of a foreign id is 404 through CIL'`
- [ ] Changes untouched: `'PUT [id] never calls CIL'`

## 6. Browser recipe

With `CIL_DOMAINS=session,catalog,reviews,subscriptions`, live, at 375 px and 1440 px:
1. A product page with reviews: the summary stars, the first page, "show more", each sort. As Noah, his own review is marked, if he has one on that product.
2. Write, edit and delete a review: works as before (through `lib/ct`). The list refreshes.
3. The subscribe options on a pod's product page show the policies.
4. As Noah: the Subscriptions tab lists his subscription. Pause it, then resume it (through `lib/ct`). The tab reflects both.

Save screenshots and a README in `plans/evidence/X7/`.

## 7. Definition of done

All tasks ticked; section 5 ticked; STATUS `Ready for review`.
