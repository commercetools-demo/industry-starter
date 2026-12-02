# X7 reviews, policies and subscriptions through CIL: evidence

Switches: `reviews` and `subscriptions`. Live project `spec-test-b2c-food`. Read only: no demo data was changed.

## What was built
- `lib/cil/reviews.ts`: one public page of reviews through the extension. The route keeps its own checks, the `mine` lookup and the page arithmetic; only the page read is switched.
- `lib/cil/subscriptions.ts`: recurrence policies (cached like today, `cil-` key prefix), the policy-by-key lookup answered from that list, the signed-in customer's subscription list and one subscription (a foreign or unknown id is the same 404).
- Switch points: `GET /api/reviews`, `GET /api/recurrence-policies`, the product page's policies, the policy check when a subscribe line is added to the bag, `GET /api/recurring-orders` and `GET /api/recurring-orders/[id]`.
- Stays on `lib/ct`: every review write, `mine`, pause/resume/cancel/skip/interval (`PUT`), and the pending-subscriptions read.

## Live parity
`scripts/cil/parity-reviews-subs.mjs` read, with the switches off and on: a product with 12 reviews (three sorts, pages 1 and 2), the four recurrence policies, Noah's subscription (list and single) and a foreign id (404). `parity-off.json` and `parity-on.json` are **identical**. The log shows `CilProductReviews`, `CilRecurrencePolicies` and `CilMySubscriptions` calls with no fallback.

## Not done here
- Rating-stats parity (the plan's X7-03) was not added as a separate test: ratings arrive with the catalog mapping, and the catalog parity run already compared them.
- The browser recipe (screenshots, writing a review, pausing a subscription) was not run.
