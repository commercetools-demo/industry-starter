<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED. -->

# Workstream X0: Foundations

Read first, in this order: `../../JUNIOR-GUIDE.md`, `../README.md`, `../ARCHITECTURE.md` (all of it), `storefront/AGENTS.md` sections "Architecture", "Lint rules", "Rules" and "Server core API", then this whole file. Load the skill `commercetools-integration-layer` before X0-03 and X0-06.

## 1. Header

| Field | Value |
| --- | --- |
| ID | X0 |
| Name | Foundations: environment, CIL GraphQL and identity clients, errors, money, enums, codegen, mock CIL server, fixture recorder, domain switches |
| Depends on | nothing |
| Developer | Dev 1 |
| Owner prerequisites | none. Anonymous CIL sessions need no API credentials. Live recording of customer fixtures uses the demo customers and `DEMO_LOGIN_PASSWORD` that are already in `storefront/.env.local` |
| Estimated effort | 5 days |
| Branch | `cil/x0-foundations` |
| Commit format | `cil-x0: X0-nn <summary>` |

## 2. Goal and scope

**Goal.** Every other workstream can write a typed GraphQL document, run it against CIL from the server, turn the result into app types, fall back to `lib/ct` safely, and test all of it without the network.

In scope: everything in section 3. Out of scope: any route or page change (X1 onwards), the extension (X3).

## 3. Contracts (others code against these from day 1)

Do not rename anything in this section. If you must change a signature, ask the lead first (`DEPENDENCY-PLAN.md`, "Contracts first").

### 3.1 Environment (`storefront/.env.example`, `lib/env.ts`)

| Name | Required | Example | Meaning |
| --- | --- | --- | --- |
| `CIL_PROJECT_KEY` | when any domain is on | `spec-test-b2c-food` | Must equal `CTP_PROJECT_KEY`. A different value is refused with `wrong_project`, like `EXPECTED_PROJECT_KEY` |
| `CIL_REGION` | no | `us-central1.gcp` | Default `us-central1.gcp` |
| `CIL_ENVIRONMENT` | no | `main` | Default `main` |
| `CIL_DOMAINS` | no | `catalog,stores` | Comma-separated subset of `session,catalog,lists,account,stores,reviews,subscriptions`. Empty means all off. An unknown entry makes startup fail with a clear message |
| `CIL_AUTH_URL` | no, local only | `http://localhost:4020/spec-test-b2c-food/main` | Overrides the identity base URL. Ignored when `NODE_ENV=production` |
| `CIL_GRAPHQL_URL` | no, local only | `http://localhost:4020/spec-test-b2c-food/main/graphql` | Overrides the GraphQL URL. Ignored when `NODE_ENV=production` |

Default URLs (ARCHITECTURE section 2):
- identity base: `https://auth.integration-layer.${CIL_REGION}.commercetools.com/${CIL_PROJECT_KEY}/${CIL_ENVIRONMENT}`;
- GraphQL: `https://graphql.integration-layer.${CIL_REGION}.commercetools.com/${CIL_PROJECT_KEY}/${CIL_ENVIRONMENT}/graphql`.

### 3.1a Proxy-safe modules (read this before 3.2)

`proxy.ts` refreshes the shopper's CIL session (X1-07). The proxy can import only modules **without** `import 'server-only'`, `next/headers` or `@/lib/env`, which is server-only. `lib/session-reconcile.ts` explains this in its header and reads `process.env` directly. So these files are **proxy-safe**: no `server-only`, no `next/headers`, no `@/lib/env`, and no import of a file that has one of them.
- `lib/cil/urls.ts`
- `lib/cil/identity.ts`
- `lib/cil/errors.ts`
- `lib/cil/money.ts`
- `lib/cil/enums.ts`
- `lib/cil/shopper-cookie.ts` (X1)
- `lib/cil/shopper-upkeep.ts` (X1)

None of them holds a secret. The cookie signing secret is passed in by the caller, as `reconcileMarket` does. X0-09 adds the test `'proxy-safe CIL modules import nothing server-only'`.

### 3.2 `lib/cil/urls.ts` (proxy-safe) and `lib/cil/config.ts` (`import 'server-only'`)

```ts
// lib/cil/urls.ts: reads process.env directly, like lib/session-reconcile.ts.
/** Identity base URL (no trailing slash) and GraphQL URL from CIL_* variables (3.1). Throws Error('cil_not_configured') when CIL_PROJECT_KEY is missing. */
export function cilUrlsFromEnv(env?: Record<string, string | undefined>): { identity: string; graphql: string };

// lib/cil/config.ts: server-only, uses the validated values of lib/env.ts.
export const CIL_DOMAIN_NAMES = ['session', 'catalog', 'lists', 'account', 'stores', 'reviews', 'subscriptions'] as const;
export type CilDomain = (typeof CIL_DOMAIN_NAMES)[number];
/** True when CIL_DOMAINS lists the domain. Reads process.env on every call (tests stub it). */
export function cilEnabled(domain: CilDomain): boolean;
/** cilUrlsFromEnv() after the lib/env.ts checks. Throws AppError('wrong_project', 500) on a project mismatch or a missing key. */
export function cilUrls(): { identity: string; graphql: string };
```

### 3.3 `lib/cil/errors.ts` (proxy-safe: no `server-only`; imports only `lib/errors.ts` and the domain-code names)

```ts
export type CilErrorKind = 'network' | 'timeout' | 'http' | 'graphql' | 'unauthenticated' | 'missing_presentment';
export class CilError extends Error {
  constructor(readonly kind: CilErrorKind, readonly status?: number, readonly codes: string[] = []) { super(`cil_${kind}`); }
}
/** Thrown inside a CIL branch to ask withCilFallback for the lib/ct path (no write has happened). */
export class CilSkip extends Error { constructor(readonly reason: FallbackReason) { super(`cil_skip_${reason}`); } }
export type FallbackReason =
  | 'no_session' | 'expired' | 'other_customer' | 'cil_error'
  | 'beyond_max_first' | 'unsupported_filter' | 'unsupported_product' | 'unsupported_input';
/** The app error for one CIL userError code (table in X0-04). */
export function userErrorToApp(code: string): AppError;
/** The app error for a CilError: 'unauthenticated' → 401 unauthorized; everything else → 503 upstream_unavailable. */
export function cilErrorToApp(e: CilError): AppError;
```

### 3.4 `lib/cil/graphql.ts` (`import 'server-only'`)

```ts
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
export interface CilCallOptions { token: string; timeoutMs?: number /* default 2500 (DX-14) */ }
/** Runs one named operation. Returns `data`. Throws CilError for transport errors and for a response with `errors`. */
export async function cilQuery<TData, TVars extends Record<string, unknown>>(
  doc: TypedDocumentNode<TData, TVars>, variables: TVars, opts: CilCallOptions,
): Promise<TData>;
```

Rules inside `cilQuery`:
- `POST` to `cilUrls().graphql` with body `{ operationName, query, variables }`. Headers are `content-type: application/json` and `authorization: Bearer <token>`. `query` is `print(doc)` from `graphql`, cached per document in a `WeakMap`.
- `AbortSignal.timeout(opts.timeoutMs ?? 2500)`. An `AbortError` or `TimeoutError` becomes `CilError('timeout')`. A `TypeError` from `fetch` becomes `CilError('network')`.
- HTTP 401 becomes `CilError('unauthenticated', 401)`. Any other non-2xx becomes `CilError('http', status)`.
- Classify a body with a non-empty `errors` array by the `extensions.code` values:
  - `UNAUTHENTICATED` → `unauthenticated`;
  - `SESSION_MISSING_PRESENTMENT` → `missing_presentment`;
  - anything else → `graphql`, with all codes in `codes`.
- **`userErrors` are data, not errors.** `cilQuery` returns them. The caller decides with `userErrorToApp`.
- Log one JSON line per call: `{ evt: 'cil_call', op, ms, status }`. **Never** log the token, the variables, the response body or an email.

### 3.5 `lib/cil/identity.ts` (proxy-safe, see 3.1a: no `server-only`; it uses `cilUrlsFromEnv` from `lib/cil/urls.ts`, never `cilUrls`)

```ts
export interface CilMarket { locale: string; currency: string; country: string }
export interface CilSession { token: string; exp: number /* epoch seconds */; identity: 'anonymous' | 'customer' }
export async function mintAnonymous(market: CilMarket): Promise<CilSession>;
/** Mints an anonymous session, then upgrades it with the password grant (the measured path, e05 and e11). */
export async function signInWithPassword(input: { email: string; password: string; market: CilMarket }): Promise<CilSession>;
/** X0 implements the request from the docs page `hosts-and-authorization`; spike X1-00 confirms or corrects it. */
export async function refreshSession(token: string): Promise<CilSession>;
/** PATCH /session returns a NEW token for the new presentment (the old one keeps the old market; measured in X0-09). Callers must store the returned session. */
export async function patchPresentment(token: string, market: CilMarket): Promise<CilSession>;
export async function setStoreScope(token: string, storeKey: string): Promise<void>;
/** Never throws: logs `cil_revoke_failed` with the HTTP status only. */
export async function revokeSession(token: string): Promise<void>;
```

- Requests go to `${cilUrlsFromEnv().identity}/session` and `/session/scope`, with the measured bodies from ARCHITECTURE section 2.
- The production guard on `CIL_AUTH_URL` (ignored when `NODE_ENV=production`, 3.1) lives in `cilUrlsFromEnv`, so it holds in the proxy too.
- `exp = Math.floor(Date.now() / 1000) + expires_in`.
- A 400 or 401 on the password grant becomes `CilError('unauthenticated', status)`. Never put the email or password in an error, a log line or a test snapshot.

### 3.6 Pure helpers (no `server-only`; client code may import these two files only)

`lib/cil/money.ts`:
```ts
/** "14.95" + "USD" → 1495. String arithmetic only. Throws on a malformed amount or a currency other than USD and CAD. */
export function toMinorUnits(amount: string, currencyCode: string): number;
/** CIL Money → app Money ({ centAmount, currencyCode }). */
export function toAppMoney(m: { amount: string; currencyCode: string }): Money;
```
`lib/cil/enums.ts`:
```ts
export function brandFromCil(v: string | null | undefined): BrandSlug | undefined;    // malvacoffee → malva-coffee
export function brandToCil(b: BrandSlug): 'malvacoffee' | 'malvadrinks';
export function fulfilmentFromCil(v: string | null | undefined): 'delivery' | 'collect' | 'subscribe' | undefined;
```

### 3.7 `lib/cil/fallback.ts` (`import 'server-only'`)

```ts
/**
 * Runs `cil` when the domain is on, otherwise `legacy`.
 * - CilSkip from `cil`: runs `legacy` and logs cil_fallback with the skip reason.
 * - CilError from `cil` on a read: runs `legacy` once and logs cil_fallback reason 'cil_error'.
 * - CilError from `cil` on a write (opts.write): throws cilErrorToApp(e). Never runs legacy (DX-13).
 * - Any other error: rethrown unchanged.
 */
export async function withCilFallback<T>(domain: CilDomain, cil: () => Promise<T>, legacy: () => Promise<T>, opts?: { write?: boolean }): Promise<T>;
```
Log line: `{ evt: 'cil_fallback', domain, reason, kind? }`. Nothing else.

### 3.8 Codegen and documents

| Path | What | In git |
| --- | --- | --- |
| `storefront/cil/schema/core.graphql` | Copy of `experiments/cil/core-schema.graphql` (the core subgraph SDL) | yes |
| `storefront/cil/schema/malva.graphql` | Our extension's SDL. X0-03 writes the **planned** SDL from `X3-extension-subgraph.md` section 3, verbatim; X3 keeps it in sync | yes |
| `storefront/cil/schema/client.graphql` | The client schema built by `scripts/cil/client-schema.mjs` | no (generated, git-ignored) |
| `storefront/lib/cil/documents/<domain>.graphql` | Named operations, names start with `Cil` | yes |
| `storefront/lib/cil/__generated__/graphql.ts` | Generated types and `TypedDocumentNode` constants, for example `CilViewerDocument` | no (generated, git-ignored) |

Scripts in `storefront/package.json`:
- `"cil:client-schema": "node scripts/cil/client-schema.mjs"`
- `"cil:codegen": "npm run cil:client-schema && graphql-codegen --config codegen.ts"`
- `predev`, `prebuild`, `pretest` and `pretypecheck` run `npm run cil:codegen`, so the generated file always exists. `check` already runs `typecheck` and `test`.
- `"cil:schema": "commercetools integration-layer schema fetch --out cil/schema/core.graphql"`. This is **lead only**: it needs the CLI logged in with a `manage_commerce_integration_layer` client, which juniors do not have.

### 3.9 Mock CIL server and fixtures

- `storefront/scripts/mock-cil-server.mjs [port]`, default port 4020 or `MOCK_CIL_PORT`, plain HTTP. Start it, then set `CIL_AUTH_URL` and `CIL_GRAPHQL_URL` to it (3.1).
- `storefront/scripts/mock-cil/fixture-key.mjs` exports `fixtureKey({ operationName, variables, scope, identity })`. It returns `<operationName>/<first 10 hex chars of sha1(stableStringify({ variables, scope, identity }))>`. The server and the recorder both use it, so they agree.
- Fixture file: `storefront/scripts/mock-cil/fixtures/<operationName>/<hash>.json`, or `default.json` as the fallback for an operation. Content: `{ "request": { "operationName", "variables", "scope", "identity" }, "response": { "data": … } }`.
- The mock's identity endpoints mint tokens `mock.<identity>.<n>`. They remember each token's scope (`PUT /session/scope`) and identity, and answer with the measured shapes. The password grant accepts the emails of `lib/auth/demo-customers.ts` with the password in `MOCK_CIL_PASSWORD` (default `mock-password`).
- `GET /__mock/calls` lists `{ kind: 'graphql' | 'identity', operationName?, path, method }` since start. `POST /__mock/reset` clears it. Tests use it to prove a switched-off domain made no call.
- An operation without a fixture answers `{ "errors": [{ "message": "no fixture for <op>", "extensions": { "code": "MOCK_NO_FIXTURE" } }] }`.

### 3.10 Recorder and smoke

- `node scripts/cil/record.mjs --op <OperationName> [--vars '<json>'] [--scope all|malva-coffee|malva-drinks] [--identity anonymous|customer] [--demo <demo key>] [--market en-US|en-CA]` reads `.env.local`. It finds the operation in `lib/cil/documents/*.graphql`, mints the live session the flags describe, runs the operation and writes the fixture. Before writing it:
  - removes any property named `token`;
  - fails if the JSON contains `Bearer`, `eyJ` or a password value.
- `node scripts/cil/smoke.mjs` runs the live smoke list of X8 gate G2: one line `OK` or `FAIL` per check, exit code 1 on any failure. X0 creates it with the core checks; X3 and X8 add the extension checks.

## 4. Tasks

- [x] **X0-00 Read and prepare.**
  - Read the files in the "Read first" line.
  - Run `node -v` and confirm it prints 22.18 or later (`@graphql-codegen/cli` 8 needs `>=22.18.0`). If it is lower, stop and write `Q-X-<next>`.
  - Run `node experiments/cil/e11-plan-facts.mjs` from the repository root with your `.env.local` in place. It is read-only. Compare its output with ARCHITECTURE section 2 and record any difference in `plans/PROJECT-FINDINGS.md`.

- [x] **X0-01 Packages and ignore rules.**
  - Install exactly these versions:
    - `npm install graphql@17.1.0 @graphql-typed-document-node/core@3.2.0`
    - `npm install -D @graphql-codegen/cli@8.0.0 @graphql-codegen/typescript@7.0.1 @graphql-codegen/typescript-operations@7.0.3 @graphql-codegen/typed-document-node@8.0.0`
  - Pin them exactly, without `^`, as `zod` is pinned. Add `cil/schema/client.graphql` and `lib/cil/__generated__/` to `storefront/.gitignore`, and add `lib/cil/__generated__/` to the ignore list in the ESLint config.
  - Confirm `npm run check` still passes (the version gate must not complain; if it does, stop and ask).

- [x] **X0-02 Environment and switches.**
  - Add the six variables of 3.1 to `.env.example` (names only) and to `lib/env.ts`, following how `CTP_PROJECT_KEY` and `EXPECTED_PROJECT_KEY` are validated there.
  - Write `lib/cil/urls.ts` and `lib/cil/config.ts` (3.2).
  - Tests in `lib/cil/config.test.ts`:
    - `'every domain is off when CIL_DOMAINS is empty'`
    - `'an unknown domain name fails with a clear message'`
    - `'a project key different from CTP_PROJECT_KEY is refused as wrong_project'`
    - `'URL overrides are ignored in production'`

- [x] **X0-03 Schema files, client schema and codegen.** [SKILL: commercetools-integration-layer]
  1. Copy `experiments/cil/core-schema.graphql` to `storefront/cil/schema/core.graphql`, unchanged.
  2. Copy the SDL block of `X3-extension-subgraph.md` section 3 into `storefront/cil/schema/malva.graphql`, unchanged.
  3. Write `scripts/cil/client-schema.mjs`. It uses only `graphql`:
     - parse both files;
     - drop `extend schema` and every `@link`;
     - prepend definitions for the federation directives used (`@key` repeatable on OBJECT | INTERFACE, `@shareable`, `@inaccessible`, `@external`, `@requires`, `@provides`, `@override`, `@tag`), so the SDL builds;
     - in `malva.graphql` drop every field marked `@external` from the `extend type` blocks, because those fields already exist in core;
     - `buildASTSchema(concatAST([...]), { assumeValidSDL: true })`;
     - remove every field that carries `@inaccessible`;
     - write `printSchema(...)` to `cil/schema/client.graphql`.
  4. Write `storefront/codegen.ts`:
     - schema `cil/schema/client.graphql`, documents `lib/cil/documents/**/*.graphql`;
     - one output `lib/cil/__generated__/graphql.ts` with the plugins `typescript`, `typescript-operations` and `typed-document-node`;
     - config `enumsAsTypes: true`, `useTypeImports: true`, `scalars: { DateTime: 'string', Date: 'string', Url: 'string', JSON: 'unknown' }`.
  5. Add the scripts of 3.8.
  6. Write the first document `lib/cil/documents/viewer.graphql`: `query CilViewer { viewer { locale country currency } }`.
  7. Tests in `scripts/cil/client-schema.test.mjs` (run by Vitest):
     - `'the client schema has no _ctId field'`
     - `'the client schema has Product.ctId from the malva SDL'`
     - `'the client schema keeps Query.search and Mutation.addToShoppingList'`
     - `'an invalid document fails codegen'`: write a temp document with an unknown field, run codegen, expect a non-zero exit.

- [x] **X0-04 Errors.**
  - Write `lib/cil/errors.ts` (3.3) with this table. Read `lib/errors.ts` and `lib/api-domain.ts` for the exact status each code already uses. Do not invent a status.

  | CIL `UserErrorCode` | App answer |
  | --- | --- |
  | `UNKNOWN_SKU`, `LIST_NOT_FOUND`, `ADDRESS_NOT_FOUND`, `ORDER_NOT_FOUND` | `not_found` |
  | `CUSTOMER_NOT_FOUND`, `NOT_AUTHORIZED` | `unauthorized` |
  | `FORBIDDEN_ACTION` | `forbidden` |
  | `INVALID_INPUT`, `INVALID_QUANTITY`, `INVALID_COUNTRY` | `validation_failed` |
  | `INVALID_CURRENT_PASSWORD` | the domain code `app/api/account/password/route.ts` answers today when `isInvalidCurrentPassword` is true (read the route; reuse that code) |
  | `PRICE_NOT_AVAILABLE` | the domain code `price_unavailable` from `lib/api-domain.ts` |
  | any other | `internal_error`, and log `{ evt: 'cil_unmapped_user_error', code }` |

  - Tests in `lib/cil/errors.test.ts`: one per row (`'UNKNOWN_SKU answers not_found'` and so on), plus `'an unauthenticated CilError answers 401'` and `'a timeout CilError answers 503 upstream_unavailable'`.

- [x] **X0-05 Money and enums.**
  - Write `lib/cil/money.ts` and `lib/cil/enums.ts` (3.6).
  - Tests:
    - `'14.95 USD is 1495'`
    - `'0.00 is 0'`
    - `'1234.5 is 123450'` (one fraction digit)
    - `'159 is 15900'` (no fraction)
    - `'-3.10 is -310'`
    - `'a malformed amount throws'` (`'1,99'`, `''`, `'1.234'`)
    - `'EUR throws'`
    - `'malvacoffee maps to malva-coffee and back'`
    - `'an unknown brand maps to undefined'`

- [x] **X0-06 GraphQL and identity clients.** [SKILL: commercetools-integration-layer]
  - Write `lib/cil/graphql.ts` (3.4) and `lib/cil/identity.ts` (3.5). Mock `fetch` in the tests.
  - Tests:
    - `'cilQuery sends operationName, the printed query and the bearer token'`
    - `'a 401 becomes an unauthenticated CilError'`
    - `'a 500 becomes an http CilError with the status'`
    - `'errors with SESSION_MISSING_PRESENTMENT become missing_presentment'`
    - `'userErrors are returned as data'`
    - `'a slow answer becomes a timeout CilError'` (fake timers)
    - `'the log line has no token and no variables'` (spy on `console.info`)
    - `'mintAnonymous sends grant_type anonymous with the market and computes exp'`
    - `'signInWithPassword mints anonymous first, then upgrades with the bearer'`
    - `'a 401 on the password grant is an unauthenticated CilError without the email'`
    - `'revokeSession never throws'`

- [x] **X0-07 Fallback helper.**
  - Write `lib/cil/fallback.ts` (3.7).
  - Tests:
    - `'a switched-off domain runs legacy and never cil'`
    - `'a CilSkip runs legacy and logs the reason'`
    - `'a read CilError runs legacy once'`
    - `'a write CilError throws upstream_unavailable and never runs legacy'`
    - `'a non-CIL error is rethrown'`

- [x] **X0-08 Mock CIL server, fixture key and recorder.**
  - Write the files of 3.9 and 3.10. Copy the header comment style of `scripts/mock-ct-server.mjs`.
  - Record the first fixtures live:
    - `CilViewer` for `en-US` and for `en-CA`;
    - with Dev 4, one anonymous and one customer (`--demo noah`) fixture of `CilViewer`, to prove the customer path.
  - Commit the fixtures. Open each file and check by eye that it holds no token and no password.
  - Tests in `scripts/mock-cil/fixture-key.test.mjs`:
    - `'the same variables in another key order give the same key'`
    - `'scope and identity change the key'`

- [x] **X0-09 Smoke script, architecture rule and docs.**
  - Write `scripts/cil/smoke.mjs` with the checks "anonymous mint", "`CilViewer` answers `en-US` USD US" and "`PATCH` to `en-CA` gives CAD CA".
  - Extend `lib/architecture.test.ts`:
    - no `'use client'` file imports `lib/cil/*`, except `lib/cil/money` and `lib/cil/enums`;
    - no file outside `lib/cil` imports `lib/cil/__generated__`;
    - no `.ts` file under `lib/cil` contains a template literal that starts with `query ` or `mutation ` (DX-10);
    - `'proxy-safe CIL modules import nothing server-only'`: the files listed in 3.1a, and every file they import transitively inside `lib/`, contain no `server-only`, `next/headers` or `@/lib/env`.
  - Add a section `## CIL (workstreams X)` to `storefront/AGENTS.md`: five bullets naming the files of section 3, the switch rule (DX-05) and the fallback rule (DX-12, DX-13).

## 5. Scenarios checklist

Tick a line only when its named test exists and passes (`--ticks` style, see JUNIOR-GUIDE).

- [x] All domains off by default: `'every domain is off when CIL_DOMAINS is empty'`
- [x] Wrong project refused: `'a project key different from CTP_PROJECT_KEY is refused as wrong_project'`
- [x] Hidden fields cannot be queried: `'the client schema has no _ctId field'`
- [x] Invalid documents fail the gate: `'an invalid document fails codegen'`
- [x] Money is exact: `'14.95 USD is 1495'`, `'a malformed amount throws'`
- [x] Tokens never logged: `'the log line has no token and no variables'`
- [x] Writes never fall back: `'a write CilError throws upstream_unavailable and never runs legacy'`
- [x] Mock and recorder agree: `'the same variables in another key order give the same key'`

## 6. Browser recipe

X0 has no UI. Instead:
1. Run `node scripts/mock-cil-server.mjs` and, in a second terminal, `CIL_DOMAINS= npm run dev`. Open `/en-US`. The page works exactly as before and `GET http://localhost:4020/__mock/calls` is `[]` (nothing calls CIL while every domain is off).
2. Run `node scripts/cil/smoke.mjs` against the live project and save the output in `plans/evidence/X0/smoke.txt` (it holds no secrets).

## 7. Definition of done

- Every task ticked with a passing `npm run check` commit; `npm run build` passes.
- Section 5 fully ticked.
- `plans/evidence/X0/README.md` lists `smoke.txt` and the fixture files recorded.
- `../STATUS.md` row X0 is `Ready for review`, with a note telling Dev 2, Dev 3 and Dev 4 that the contracts are merged.
