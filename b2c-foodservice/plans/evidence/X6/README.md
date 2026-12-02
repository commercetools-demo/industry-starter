# X6 stores and stock through CIL: evidence

Switch: `CIL_DOMAINS=session,catalog,stores`. Live project `spec-test-b2c-food`.

## What was built
- `lib/mappers/inventory.ts`: the pure stock rules, extracted from `lib/ct/inventory.ts` with no behaviour change (every old test still passes). Both paths feed it the same `StockRow`.
- `lib/cil/stores.ts` (`getStoresForCountryViaCil`, `getStoreAvailabilityViaCil`, `getInventoryDetailViaCil`), `lib/cil/mappers/stock.ts`, `lib/cil/documents/stores.graphql`. Stores are cached with the same kind and TTL as the old path (`cil-` key prefix). Stock is never cached. More than 50 SKUs go out in chunks of 50.
- Switch points: `GET /api/channels`, `GET /api/availability`, the store part of the shell (still never throws), and the stock part of the product page (the in-store scan reads stock through the product page, so it follows).

## Live parity
`scripts/cil/parity-stores.mjs` read `/api/channels` (US and CA) and `/api/availability` for three SKUs (two real, one unknown) with the switch off and on. `parity-off.json` and `parity-on.json` are **identical** (six stores for the US, none for Canada). The log shows `CilCollectionStores` and `CilStoreStock` calls with the switch on and no fallback. The product page answers 200 with its stock read through CIL.

## Not done here
The browser recipe (screenshots at 375 and 1440 px, in-store scan) was not run: the parity files and the log are the evidence for now.
