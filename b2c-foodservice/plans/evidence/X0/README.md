<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED. -->

# Evidence X0: Foundations

| File | What it shows |
| --- | --- |
| `smoke.txt` | `node scripts/cil/smoke.mjs` against the live project `spec-test-b2c-food`: anonymous mint, `CilViewer` en-US USD US, `PATCH` to en-CA gives CAD CA (3 of 3 OK) |

Fixtures recorded live (`storefront/scripts/mock-cil/fixtures/CilViewer/`), checked by eye: no token, no `Bearer`, no `eyJ`, no password.
- `ef10849b4d.json`: anonymous, `en-US` (USD, US)
- `11a0ca0020.json`: anonymous, `en-CA` (CAD, CA)
- `3972353bd8.json`: customer (`--demo noah`), `en-US`

## Findings during X0

- **`PATCH /session` returns a new token** (`{ token, expires_in, identity }`). The new token has the new presentment; the old token keeps the old one. The plan said `patchPresentment` returns nothing. It now returns the new `CilSession`, and ARCHITECTURE, X0 and X1 are updated. X1 must store the returned token.
- **The fixture key has an optional `market`.** Without it, the en-US and en-CA fixtures of `CilViewer` would have the same name. `market` joins the hash only when given (`record.mjs --market`), so market-independent fixtures keep the plain key. The mock tries the market key, then the plain key, then `default.json`.
- **`INVALID_CURRENT_PASSWORD` and `PRICE_NOT_AVAILABLE`** map to `validation_failed` plus a `domainCode` on a `CilUserError` (D's `ErrorCode` stays closed). The route answers `domainError(domainCode, status)`.
- Baseline `npm run check` on a clean checkout fails two tests before any CIL work (`.nvmrc` is 24; `app/tokens.test.ts` needs the owner's `styles.css`). Q-X-14.
- Two existing guards were adjusted: `check-bundle-secrets.test.ts` lists the `CIL_*` names as non-secret settings; `check-secrets.test.ts` no longer treats a host name `….commercetools.com` as the `~/.commercetools` credentials folder.
- Not done here: browser recipe step 1 (dev server with the mock, `GET /__mock/calls` is `[]`). No route calls CIL yet, so nothing can call it. It becomes testable with X1.
