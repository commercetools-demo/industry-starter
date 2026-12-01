<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED. -->

# Workstream X1: the shopper's CIL session as a companion

Read first, in this order: `../../JUNIOR-GUIDE.md`, `../ARCHITECTURE.md` (DX-02, DX-12, DX-15 especially), `storefront/AGENTS.md` sections "Auth and session (workstream J)" and "Browse and cart core" (the FIX-2 paragraph about `proxy.ts`), `storefront/lib/auth/login-flow.ts`, `storefront/proxy.ts`, `storefront/lib/session.ts`, `storefront/lib/session-reconcile.ts`, then this whole file. Load `commercetools-integration-layer` before X1-00 and X1-02.

## 1. Header

| Field | Value |
| --- | --- |
| ID | X1 |
| Name | Session companion: a CIL customer session minted at sign-in, kept fresh by `proxy.ts`, revoked at sign-out, moved with the market |
| Depends on | X0 (merged). Spike X1-00 has no dependency and runs in wave 1 |
| Developer | Dev 1. **X1-00 is done by Dev 4 in wave 1** |
| Owner prerequisites | none (demo customers and `DEMO_LOGIN_PASSWORD` are in `.env.local`) |
| Estimated effort | 5 days (X1-00: 1 day) |
| Branch | `cil/x1-session-companion` (X1-00: commit to `cil/x1-spike` and merge first) |
| Commit format | `cil-x1: X1-nn <summary>` |

## 2. Goal and scope

**Goal.** Whenever a customer is signed in to the storefront, the server also holds a valid CIL customer session for them in `malva-cil`, in the same market. The CIL-served customer domains (`lists`, `account`, `subscriptions`) can then call CIL as that customer. If the CIL session cannot be kept, nothing breaks: those domains fall back (DX-12).

In scope: the cookie, minting at login, demo login and registration, refresh, presentment, revoke, and the contract `getShopperToken()` that X4, X5 and X7 use.

Out of scope:
- The app session (`malva-session`) and its rules: unchanged.
- Platform sign-in, guest-cart merge, registration rules, rate limits: unchanged (DX-02).
- Anonymous CIL sessions for shoppers: not needed. Catalog reads use catalog sessions (X2), and nothing writes a cart through CIL.

## 3. Contract for other workstreams (publish X1-03 early)

`storefront/lib/cil/shopper.ts` (`import 'server-only'`):

```ts
/**
 * The signed-in customer's CIL token for this request.
 * Throws CilSkip('no_session') when the shopper is a guest, the cookie is missing or the `session` domain is off;
 * CilSkip('other_customer') when the cookie's cid differs from the app session's customerId;
 * CilSkip('expired') when exp is in the past.
 * Never calls CIL itself (proxy.ts refreshes; X1-07).
 */
export async function getShopperToken(): Promise<string>;
/** After a successful platform sign-in. Never throws: on any CIL failure logs cil_companion_failed and sets nothing. */
export async function startShopperSession(res: NextResponse, input: { email: string; password: string; customerId: string; market: CilMarket }): Promise<NextResponse>;
/** At sign-out. Revokes (best effort) and deletes the cookie. Never throws. */
export async function endShopperSession(res: NextResponse): Promise<NextResponse>;
/** After a market change. PATCHes presentment and rewrites the cookie's market. On failure deletes the cookie (fallback, DX-12). */
export async function syncShopperMarket(res: NextResponse, market: CilMarket): Promise<NextResponse>;
```

`storefront/lib/cil/shopper-cookie.ts`. **No `server-only`**, because `proxy.ts` imports it, as `lib/session-reconcile.ts` is imported. It uses `jose` exactly like `lib/session-reconcile.ts`:

```ts
export const SHOPPER_COOKIE = 'malva-cil';
export interface ShopperCookie { v: 1; token: string; exp: number; cid: string; market: CilMarket }
export async function encodeShopperCookie(p: ShopperCookie, secret: string): Promise<string>;
/** null for a missing, tampered or malformed value (never throws). */
export async function decodeShopperCookie(value: string | undefined, secret: string): Promise<ShopperCookie | null>;
export function shopperCookieOptions(exp: number, nowSeconds: number): { httpOnly: true; sameSite: 'lax'; path: '/'; secure: boolean; maxAge: number };
```

Until X1-03 is merged, X4, X5 and X7 stub `getShopperToken` in their tests with `vi.mock('@/lib/cil/shopper')`, and run the browser against the mock CIL server with the mock token `mock.customer.1`.

## 4. Design

### D1. When the companion is minted

| Route | Hook point | Email and password from |
| --- | --- | --- |
| `POST /api/auth/login` | inside `signInAndRespond` in `lib/auth/login-flow.ts`, after `signIn` succeeded and the response is built | the request body (already validated by the route) |
| `POST /api/auth/demo-login` | same function (`signInAndRespond` is shared) | the server-side demo mapping (`lib/auth/demo-customers.ts`) and `DEMO_LOGIN_PASSWORD` |
| `POST /api/auth/register` | in the route, after `signedInResponse(result, session, 201)` | the request body |

Rules:
- Mint **only after** the platform accepted the credentials. A wrong password never reaches CIL. The existing rate limiters therefore also limit CIL.
- `customerId` is `result.customer.id`, the platform's answer.
- `market` is the session market after sign-in (`getMarket()`, or the session passed in).
- Skip silently when `cilEnabled('session')` is false.
- A CIL failure never changes the sign-in response. The shopper is signed in either way, and the customer domains fall back.
- The password lives only in local variables of the request. Never log it, never put it in an error, never pass it to a function that logs its arguments.

### D2. Upkeep in `proxy.ts` (page requests only, after `reconcileMarket`)

1. Decode `malva-cil`. Missing or invalid: do nothing.
2. If the cookie's `cid` differs from the `customerId` in `malva-session` (decode it as `session-reconcile` does), delete `malva-cil`. This covers a stale cookie after a sign-out that did not complete.
3. If `exp - now < REFRESH_WINDOW_SECONDS`, call `refreshSession(token)`.
   - Success: write the new token and `exp`.
   - `unauthenticated`: delete the cookie (fallback).
   - Anything else: keep the cookie and try again on the next page.
   - `REFRESH_WINDOW_SECONDS` = 86,400 (24 hours) unless X1-00 shows that a refresh does not give a full lifetime. In that case the lead sets it from the spike result.
4. If the cookie's `market` differs from the URL market (`first` segment), call `patchPresentment`, write the **returned new token** and the new market. On failure delete the cookie.
5. Write the cookie only where `mayWriteCookies(request)` is true, exactly as the existing session cookies are written.

**At most one CIL call per page request**, and none when the token is not due and the market matches. Steps 3 and 4 both due: refresh first, then patch with the new token. That is two calls, and it happens rarely. Wrap both in a 2,500 ms timeout (DX-14) so a slow CIL never blocks a page longer than that.

### D3. Sign-out and market switch

- `POST /api/auth/logout`: after the existing logic, call `endShopperSession(res)`.
- `PUT /api/session/market`: after the existing `rebuildCart` and session update, call `syncShopperMarket(res, newMarket)` when the shopper has a CIL cookie. The cart carry-over stays as it is: a CA/CAD CIL session sees no cart (e03), and the cart is not served by CIL.

## 5. Tasks

- [ ] **X1-00 Spike: session lifetime and refresh (Dev 4, wave 1).** [SKILL: commercetools-integration-layer]
  - Write `experiments/cil/e12-session-refresh.mjs`, reusing `lib.mjs` and the sign-in snippet of `e05`. It must not print tokens or passwords. For each step it prints the status, the **names** of the response fields and `expires_in`:
    1. Read the CIL docs page `hosts-and-authorization` (https://docs.commercetools.com/commerce-integration-layer/hosts-and-authorization) and write down the exact refresh request.
    2. Mint anonymous, then refresh at once. Does `expires_in` start again at about 10,800?
    3. Sign in as `noah.patel@example.com`, then refresh. Does `expires_in` start again at about 172,800?
    4. Is the refreshed token a new string? Does the old token still work for `viewer`?
    5. Revoke (`DELETE /session`), then refresh, then query `viewer`. Record the statuses.
    6. Password grant **without** the anonymous bearer: does it work?
    7. `PATCH /session`: answered in X0-09, it returns a new token and the old one keeps the old presentment (X1-00 only re-checks that the old token still works)
    8. Token length in bytes, anonymous and customer.
    9. Optional, in the background: mint anonymous, wait 3 h 05 min, refresh. Does refreshing an expired token work? Run it with `run_in_background` or `nohup`, never in a blocking terminal.
  - Save the output in `plans/evidence/X1/e12-output.txt`.
  - Write the answer to Q-X-8 in `../QUESTIONS.md`, and correct `refreshSession` in `lib/cil/identity.ts` if X0 guessed the request wrong (send the change to Dev 1).
  - **Size check.** If the customer token is longer than 3,000 bytes, write `Q-X-<next>`: the signed cookie must stay under 4,096 bytes.

- [ ] **X1-01 Cookie codec.** Write `lib/cil/shopper-cookie.ts` (section 3).
  - Tests:
    - `'a cookie round-trips'`
    - `'a tampered cookie decodes to null'`
    - `'a cookie signed with another secret decodes to null'`
    - `'maxAge is the remaining lifetime and never negative'`
    - `'secure is false only in development'`

- [ ] **X1-02 Refresh request.** Align `refreshSession` with the X1-00 result. Add `'refreshSession sends the documented refresh request'` to `lib/cil/identity.test.ts`.

- [ ] **X1-03 `lib/cil/shopper.ts`.** Implement section 3. Merge this task on its own as soon as it passes, and tell Dev 4.
  - Tests:
    - `'a guest gets CilSkip no_session'`
    - `'the session domain switched off gives CilSkip no_session'`
    - `'a cookie for another customer gives CilSkip other_customer'`
    - `'an expired cookie gives CilSkip expired'`
    - `'a valid cookie returns its token'`
    - `'startShopperSession sets malva-cil with cid and market'`
    - `'startShopperSession sets nothing and does not throw when CIL fails'`
    - `'endShopperSession revokes and deletes the cookie even when revoke fails'`
    - `'syncShopperMarket patches presentment and rewrites the market'`
    - `'syncShopperMarket deletes the cookie when the patch fails'`

- [ ] **X1-04 Login and demo login.** Call `startShopperSession` in `signInAndRespond` (D1). Do not change its signature; it already receives `email` and `password`.
  - Tests in `lib/auth/login-flow.test.ts` (or the existing route tests; reuse `test/fake-carts.ts` if they do):
    - `'a successful sign-in also sets malva-cil'`
    - `'a wrong password makes no CIL call'`
    - `'sign-in succeeds with the same body when CIL is down'`
    - `'the password never appears in a log line'` (spy on every `console` method and assert on all arguments)

- [ ] **X1-05 Registration.** Call `startShopperSession` in `app/api/auth/register/route.ts` after `signedInResponse`.
  - Tests:
    - `'registration also sets malva-cil'`
    - `'a refused registration makes no CIL call'`

- [ ] **X1-06 Logout.** Call `endShopperSession` in `app/api/auth/logout/route.ts`.
  - Tests:
    - `'logout deletes malva-cil and revokes the session'`
    - `'logout succeeds when revoke fails'`

- [ ] **X1-07 Upkeep in `proxy.ts`** (D2). Put the logic in a testable module `lib/cil/shopper-upkeep.ts` with `upkeepShopperCookie(input): Promise<{ set?: ShopperCookie; delete?: true } | null>`. It is **proxy-safe** (X0 section 3.1a): it imports only `identity.ts`, `shopper-cookie.ts` and `errors.ts`; the signing secret and the session's `customerId` come in through `input`. `proxy.ts` only calls it and writes the cookie. If X0's proxy-safe test fails on your import, do not add `server-only` anywhere: move the offending code out of the import chain.
  - Tests in `lib/cil/shopper-upkeep.test.ts`:
    - `'no CIL call when the token is not due and the market matches'`
    - `'a due token is refreshed'`
    - `'an unauthenticated refresh deletes the cookie'`
    - `'a network error on refresh keeps the cookie'`
    - `'a market mismatch patches presentment'`
    - `'a cookie for another customer is deleted without a CIL call'`
    - `'a refresh slower than 2500 ms is abandoned'` (fake timers)
  - Run the existing `proxy` and `session-reconcile` tests: they must still pass unchanged.

- [ ] **X1-08 Market switch.** Call `syncShopperMarket` in `app/api/session/market/route.ts` (D3).
  - Tests:
    - `'a market switch patches the CIL presentment'`
    - `'a market switch without malva-cil makes no CIL call'`
    - `'the cart carry-over answer is unchanged'` (`droppedLines` still present)

- [ ] **X1-09 Browser recipe and evidence** (section 7). Update `storefront/AGENTS.md` "CIL (workstreams X)" with two bullets: the companion rule and `getShopperToken`.

## 6. Scenarios checklist

- [ ] Sign-in never depends on CIL: `'sign-in succeeds with the same body when CIL is down'`
- [ ] CIL never sees a wrong password: `'a wrong password makes no CIL call'`
- [ ] Passwords are never logged: `'the password never appears in a log line'`
- [ ] A cookie only serves its own customer: `'a cookie for another customer gives CilSkip other_customer'`, `'a cookie for another customer is deleted without a CIL call'`
- [ ] Pages pay nothing in the common case: `'no CIL call when the token is not due and the market matches'`
- [ ] Session lost means fallback, not sign-out: `'an unauthenticated refresh deletes the cookie'` (and the app session is untouched)
- [ ] Market stays in step: `'a market switch patches the CIL presentment'`

## 7. Browser recipe

Run against the live project with `CIL_DOMAINS=session` and the Chrome DevTools MCP:
1. `/malva-coffee/en-US` as a guest: no `malva-cil` cookie (Application panel). Save a screenshot as `X1-09-guest-375.png`.
2. Use demo sign-in as Noah. `malva-cil` exists, is HttpOnly and expires in about 2 days. Its value is a signed token; do not copy it anywhere.
3. Switch the market to Canada. The network panel shows `PUT /api/session/market` with status 200. On the next page the proxy makes no CIL call. Use the server log line `cil_call` to confirm there is none.
4. Sign out. `malva-cil` is gone.
5. Repeat step 2 with CIL unreachable (`CIL_AUTH_URL=http://localhost:9` in development only). Sign-in works and there is no `malva-cil`.
6. Run once with `APP_MODE=instore`: sign-in (if the mode offers it) behaves the same.

Evidence goes in `plans/evidence/X1/`: screenshots at 375 px and 1440 px, `e12-output.txt` and a README.

## 8. Definition of done

- All tasks ticked with passing `npm run check`; `npm run build` passes.
- Q-X-8 answered from X1-00. `REFRESH_WINDOW_SECONDS` set from it, with the reason in a code comment.
- Section 6 ticked; evidence saved; STATUS row `Ready for review`.
