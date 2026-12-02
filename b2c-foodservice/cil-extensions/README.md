# Malva CIL extensions

One extension, `extensions/malva`, merged into the single bundle a project deploys. It adds read-only
fields to the Experience API that CIL does not have natively: `Product.ctId`, `ratingStats`,
`variantRefs`, `recurringPrices`; root fields `collectionStores`, `storeStock`, `recurrencePolicies`,
`productReviews`; and `Customer.subscriptions`.

Root fields return public data only. `Customer.subscriptions` hangs off the signed-in customer entity,
so there is no root field that takes a customer id. Records leave as allowlisted JSON strings
(`src/allowlists.ts`).

## Develop

```bash
pnpm install
pnpm test        # offline unit tests
pnpm typecheck
pnpm lint
```

The SDL is the frozen contract in `extensions/malva/src/schema.contract.graphql`. After a schema
change, regenerate the storefront copy and its types:

```bash
node scripts/export-sdl.mjs && (cd ../storefront && npm run cil:codegen)
```

## Push (owner only)

`push` replaces the one bundle the project stores. Run it yourself, for project `spec-test-b2c-food`.

1. Sign in: `commercetools auth login --project-key spec-test-b2c-food` (a client with
   `manage_commerce_integration_layer`).
2. Create a read-only API client in the Merchant Center (OA-X-a) with scopes `view_products`,
   `view_published_products`, `view_recurring_orders`, `view_recurrence_policies`.
3. Set the config. Secrets use `--secret` and never go into chat or git:
   ```bash
   commercetools integration-layer config set CT_PROJECT_KEY spec-test-b2c-food
   commercetools integration-layer config set CT_AUTH_URL https://auth.us-central1.gcp.commercetools.com
   commercetools integration-layer config set CT_API_URL https://api.us-central1.gcp.commercetools.com
   commercetools integration-layer config set CT_CLIENT_ID <client id>
   commercetools integration-layer config set CT_CLIENT_SECRET <client secret> --secret
   commercetools integration-layer config set CT_SCOPES "view_products:spec-test-b2c-food view_published_products:spec-test-b2c-food view_recurring_orders:spec-test-b2c-food view_recurrence_policies:spec-test-b2c-food"
   ```
4. Allow the two hosts (OA-X-b):
   ```bash
   commercetools integration-layer allowlist add auth.us-central1.gcp.commercetools.com api.us-central1.gcp.commercetools.com
   ```
5. Validate, then push:
   ```bash
   pnpm validate
   pnpm push
   commercetools integration-layer extension status
   ```
6. Smoke test from the storefront: `cd ../storefront && node scripts/cil/smoke.mjs`.

## Notes from the first real push

- Entities are declared as `type Product @key(fields: "id") { id: ID! ... }`, not `extend type` with `id @external`. The
  composer rejected the `extend` form, and `@requires(fields: "_ctId")` composes only with the plain form.
- `pnpm validate|push|build|dev` run inside `extensions/malva` without `--all`. With `--all` the CLI (1.3.1) embeds the already
  federated SDL, and the runtime then fails to load it ("Query._entities can only be defined once").
