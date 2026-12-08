<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED. -->

# Workstream X9: Conditional work (gated)

**No task in this file may start until its gate is open and the lead has written a full workstream file for it.** This file exists so that everything discussed in the analysis has a place, with the exact condition that would make it fit. Each entry has:
- **Gate**: what must be true;
- **Today's blocker**: the exact missing field or behaviour;
- **Scope sketch**: what the workstream would do;
- **Risks**.

## X9-A Cart on CIL (A2, C4)

- **Gate:**
  - Q-X-1 is answered, and the live schema (`npm run cil:schema`, lead) shows a writable line `custom` on `AddCartLineInput` and `UpdateCartLineCustomFieldsInput` typed with `McfLineFulfilmentCustomInput`;
  - also a per-line supply channel and a per-line recurrence input.
- **Today's blocker:**
  - `AddCartLineInput` has only `sku`, `quantity` and `distributionChannelIdOverride`;
  - `UpdateCartLineCustomFieldsInput` has only `lineId`;
  - there is no line `key` and no `externalPrice` input (preset bundles);
  - `addCartLine` accepted quantity 5000 (no stock cap, e03);
  - a CA/CAD session sees an empty cart (no carry-over, e03).
- **Scope sketch:**
  - CIL anonymous shopper sessions;
  - the cart read and its writes through CIL;
  - sign-in through the CIL password grant only (it merges the anonymous cart, e05), with `lib/ct/auth.ts` platform sign-in retired;
  - the stock cap and the "drinks cannot be collected or subscribed" rule as a Managed API Extension (X9-E);
  - carry-over and preset bundles stay in Next.js unless CIL adds line keys and external prices.
- **Risks:**
  - the largest change in the app (`lib/ct/cart.ts` is 904 lines);
  - the checkout clone carts (X9-B);
  - the error message of a line hook is lost (`LINE_ITEM_HOOK_FAILED`, report finding 7).

## X9-B Hosted Checkout through `beginPayment` (A3)

- **Gate:**
  - the owner creates a checkout routing rule (a new OA row) with a catch-all, and spike X9-B-00 pays a **single-group** bag through `beginPayment` in the Stripe test mode;
  - for mixed bags, X9-A must be done **and** CIL must be able to pay a cart that is not the session's active cart, or the mixed-bag strategy changes (`lib/checkout/strategy.ts`).
- **Today's blocker:**
  - `beginPayment` answered `CHECKOUT_NOT_CONFIGURED` and `viewer.checkoutMode` is `null` (report finding 9);
  - the mixed-bag clones are not the active cart;
  - `Cart.custom` cannot hold the pickup person;
  - `beginPayment` takes no expected total and no order number.
- **Scope sketch:** `POST /api/checkout/session` gets its `paymentTicket` from `beginPayment` instead of `lib/ct/checkout-session.ts`. The Browser SDK side (`lib/checkout/hosted-sdk.ts`) stays.

## X9-C Orders read through CIL (A4)

- **Gate:** the lead accepts an `Order` entity extension. `Order` has `_ctId` and `@key(fields: "id")`, so this is possible today. The extension would add `Order.malvaLineRefs: [{ lineId (commercetools), key, supplyChannelKey }]`, read through the HTTP API with the extension client (it needs `view_orders`).
- **Today's blocker:**
  - `OrderListItem` has no `lines` and no workflow `state`, but `OrderCard` reads `lines`, `collect`, `status`, `hasShip` and `hasCollect`;
  - `OrderLine` has no `key` and no supply channel;
  - `ReturnLine` has `sku` and no line id;
  - guest orders are read by id after the hosted Checkout, without a customer session.
- **Scope sketch:** the order **detail** for signed-in customers through `order(id:)` plus the extension field, mapped to the one `OrderView` with a parity test. The list stays (one `order(id:)` per card would be N+1). The confirmation page for guests stays.
- **Risk:** two mappers for one `OrderView`. The parity tests must cover collect, ship, mixed, bundle and returned orders.

## X9-D Reorder and returns through CIL (A4)

- **Gate:** spike X9-D-00 on an order **created for the test** with `cd seed && npm run seed:order` tooling, never a demo customer's real order:
  - does `reorder` copy line custom fields, supply channel, `recurrenceInfo` and `externalPrice` into the cart?
  - what does `requestReturn` enforce (return window, remaining quantities), and which shipment state does it write?
  - reorder also needs X9-A, because it writes the cart.
- **Today's blocker:** none of these behaviours is measured. Bundles and drink modifiers need app rules on reorder.

## X9-E Managed API Extension on carts

- **Gate:** the owner wants the cart rules enforced for every client (the assistant, other touchpoints), and accepts that the handler runs on **every** cart write, including the storefront's own.
- **Scope sketch:** a handler that blocks:
  - a collect or subscribe line of a Malva Drinks product;
  - a quantity above the online stock;
  - a modifier that is not allowed for the drink.
- **Risks:**
  - about a 2 s default timeout and chained handler limits;
  - the shopper sees `LINE_ITEM_HOOK_FAILED` without the reason, so the storefront must keep its own pre-checks for good messages;
  - the handler sees the resource only, with no session or market.

## X9-F Shopper-scoped writes in the extension (C1, D1)

- **Gate:** Q-X-3 answered with a supported way for an extension mutation to know the signed-in customer.
- **Scope sketch:** pause, resume, cancel, skip and set interval of a recurring order; create, edit and delete a review, as extension mutations. Then `PUT /api/recurring-orders/[id]` and the review writes switch to CIL.

## X9-G Longer CIL sessions through the `extension` grant (B1)

- **Gate:** the owner answers Q-X-2 with "no fallback", or X8-04 shows that too many customer requests fall back with reason `expired`.
- **Scope sketch:** an identity extension with `onResolveLogin` and `onRevalidateSession` that lets the server mint a fresh customer session for a customer the app session already knows, without the password. This needs its own security review before any code.

## X9-H Address book, saved cards and account deletion (B2, B3)

- **Gate:** CIL adds what is missing:
  - `phone` and first and last name on `AddressBookInput`, and commercetools address ids, for the address book;
  - `Customer.paymentMethods` with remove and set-default, for saved cards;
  - a `deleteAccount` mutation with password confirmation, for deletion.
- **Scope sketch:** switch the corresponding routes as X5 did, with the same fallback rules.

## X9-I Home product strips (A1)

- **Gate:** CIL adds `key` to `Query.product`, or the owner agrees to name home products by slug in the home configuration.
- **Scope sketch:** `getProductSummaryByKey` callers switch to `product(slug:)` or `product(key:)` behind `catalog`.
