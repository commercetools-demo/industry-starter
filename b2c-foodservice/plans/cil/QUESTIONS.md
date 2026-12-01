<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED. -->

# Questions for the CIL migration

Format as in `../QUESTIONS.md`: id `Q-X-<n>`, who answers, the question, **the default being built**, what it blocks, status. Build to the default until it is answered. Spikes write their measured answer into the "Answer" column and set the status to `Answered (spike)`. The lead then updates `ARCHITECTURE.md` when an answer changes a decision.

Add new questions at the end with the next free number. When several people add questions at once, use `notes/questions-X<n>.md` in this folder and the lead consolidates them.

| ID | To | Question | Default being built | Blocks | Status | Answer |
| --- | --- | --- | --- | --- | --- | --- |
| Q-X-1 | CIL team (owner sends) | The docs say `addCartLine` and `updateCartLineCustomFields` take a project-specific `custom` input. The live schema has no such field on `AddCartLineInput` or `UpdateCartLineCustomFieldsInput`, although `CartLine.custom` and the input type `McfLineFulfilmentCustomInput` exist. Bug, missing setting, or not supported? | The cart stays in Next.js | X9-A | Open | |
| Q-X-2 | Owner | A CIL customer session lasts 2 days and has no refresh token. The app's sign-in lasts 30 days. When the CIL session is gone, should the shopper (a) keep using the site, with saved items, profile and subscriptions served the old way, or (b) be signed out? | (a), DX-12 | none | Open | |
| Q-X-3 | CIL team (owner sends) | Is there a supported way for an extension **mutation** to learn the signed-in customer, so shopper-scoped writes (subscription changes, reviews) could live in an extension? | No extension mutations (DX-06) | X9-F | Open | |
| Q-X-4 | Owner | May the seed create two Stores `mcf-brand-malva-coffee` and `mcf-brand-malva-drinks` (each with its brand's product selection) in the shared project? They are removable through the seed's cleanup | Yes, through the seed only | X2-00 live run | Open | |
| Q-X-5 | Owner | Listing pages through CIL show at most `MAX_FIRST` products per listing (100 by default). Later pages use the old path (DX-11). The largest listing today has 79 products. Acceptable? | Yes | none | Open | |
| Q-X-6 | CIL team (owner sends) | What are the rate limits per session and per project? Is one server-held anonymous session per brand and market acceptable for all catalog traffic? | One session per (scope, market), with a pool of 4 if X8-04 sees throttling | X8-04 | Open | |
| Q-X-7 | Owner | The address book stays in Next.js because CIL's `AddressBookInput` has one `name` and no `phone`. Acceptable? | Yes | none | Open | |
| Q-X-8 | Spike X1-00 | Does `grant_type: refresh` give a new full lifetime (a sliding session)? Does it work after the token has expired? What is the exact request? | DX-12 fallback in every case | X1-05 | Open | |
| Q-X-9 | Owner | The extension needs its own read-only API client (`view_products`, `view_published_products`, `view_recurring_orders`, `view_recurrence_policies`). Its secret is stored in the CIL extension config, outside Netlify. Acceptable? | Yes (OA-X-a) | X3 live | Open | |
| Q-X-10 | Spike X2-00 | Does `ProductFilter.categorySlug` include subcategories? Does `search` return a category facet that can build the brand's category tree? | The category tree stays on `lib/ct` | X2-07 | Open | |
| Q-X-11 | Spike X2-00 | With a brand Store scope: is the set of SKUs equal to today's listing for that brand and market (no `MCF-MOD-*`)? Are the prices equal? What is the largest `first` accepted? | DX-04 Stores; DX-11 `MAX_FIRST` = 100 | X2-02 onwards | Open | |
| Q-X-12 | Spike X5-00 | Does `changePassword` through CIL keep the customer's other sessions valid? Does the platform session the app uses still work afterwards? | The route behaves as today: the shopper stays signed in | X5-03 | Open | |
| Q-X-13 | Spike X4-00 | Does `addToShoppingList` on a list with the SKU already present add a second line or raise the quantity? Does `shoppingLists` return the lines newest first? | The mapper de-duplicates by SKU and sorts by `addedAt` descending itself | X4-03 | Open | |
| Q-X-14 | Owner | On a clean checkout `npm run check` fails before any CIL work: `scripts/check-versions.test.ts` (`.nvmrc` is `24`, the gate wants 22) and `app/tokens.test.ts` (needs the owner's `styles.css`, not in the repo). Should `.nvmrc` become 22 and the tokens test skip when `styles.css` is absent? | Left as is. X0 treats these two as the known baseline and adds no new failure | none | Open | |
