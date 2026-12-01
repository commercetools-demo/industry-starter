# X3 evidence: extension subgraph `malva`

Package: `b2c-foodservice/cil-extensions` (`extensions/malva`). Status: built and unit-tested; **not pushed**.
The push to CIL is the owner step OA-X-c (README "Push (owner only)").

## What exists

- SDL equal to the frozen contract (`schema.contract.graphql`, checked by `schema.test.ts`; exported to
  `storefront/cil/schema/malva.graphql` by `scripts/export-sdl.mjs`, no diff).
- Resolvers: `Product.ctId|ratingStats|recurringPrices|variantRefs`, `Query.collectionStores|storeStock|recurrencePolicies|productReviews`,
  `Customer.subscriptions`.
- Allowlists (`allowlists.ts`) for channel, recurrence policy, review and recurring order.
- `ct.ts`: token cache (refresh 60 s before expiry), 1500 ms timeout, errors carry the status only, logs carry the path without query.
- `batch.ts`: projection reads batched per tick, chunks of 50, non-UUID ids never fetched.

## DX-06 (no customer id on a root field)

No root field takes a customer or a customer id. `Customer.subscriptions` is a field of the federation entity and
reads `parent._ctId`, which the Experience API supplies from the signed-in shopper's session. A client cannot name another customer.
`schema.test.ts` fails if a `Mutation` type or a `customerId`/`customer:` argument appears.

## Checks run

- `pnpm test`: 34 passed. `pnpm typecheck` and `pnpm lint`: clean.
- Secrets: `.env` and `node_modules` are git-ignored (`git check-ignore`); `.env.example` has names only.

## Not done (owner)

- OA-X-a read-only client, OA-X-b allowlist, OA-X-c push, OA-X-f local serve (X3-08).
- After the push: `node scripts/cil/smoke.mjs` (extension checks added) saved as `smoke-after-push.txt`, then the X2 live checks.
