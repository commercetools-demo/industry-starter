<!-- SPDX-License-Identifier: MIT -->
<!-- Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED. -->

# Workstream X5: Profile name and password through CIL

Read first:
- `../../JUNIOR-GUIDE.md`;
- `../ARCHITECTURE.md` (DX-12, DX-13);
- `storefront/AGENTS.md` "Account area (workstream L)";
- the files `storefront/app/api/account/profile/route.ts`, `storefront/app/api/account/password/route.ts`, `storefront/lib/ct/customer.ts`;
- this whole file.

Load `commercetools-integration-layer`.

## 1. Header

| Field | Value |
| --- | --- |
| ID | X5 |
| Name | Profile: change first and last name through CIL; change password through CIL. Reading the profile, the phone, the default address, the address book, deletion and saved cards stay |
| Depends on | X0, X1-03 |
| Developer | Dev 4 (spike X5-00 in wave 1) |
| Owner prerequisites | none |
| Estimated effort | 3 days |
| Branch | `cil/x5-account-profile` |
| Commit format | `cil-x5: X5-nn <summary>` |

## 2. Goal and scope

**What moves.**
- `PATCH /api/account/profile` with **only** `firstName` and/or `lastName` → `updateProfile(input: { firstName, lastName })`.
- `POST /api/account/password` → `changePassword(currentPassword, newPassword)`.

**What stays, and why (exact fields).**
- `GET /api/account/profile` and every answer's `profile`: `AccountProfile.defaultShippingAddressId` is a commercetools address id, but CIL's `SavedAddress.id` is an opaque node id. After a CIL write, the route reads the profile with `getProfile` as today.
- A PATCH with `phone` or `defaultShippingAddressId`: `UpdateProfileInput` has only `firstName` and `lastName`; `AddressBookInput` has no `phone`.
- The address book, account deletion and saved payment methods: see `../ROUTE-MAP.md`.

**What never moves.** The route's validation, the password policy, the rate limit (5 per 10 minutes), and the session-cookie refresh after a name change. They run **before** and **after** the CIL call exactly as today.

## 3. Design

| File | Content |
| --- | --- |
| `lib/cil/documents/account.graphql` | `CilUpdateName($firstName: String, $lastName: String)` (selects `customer { firstName lastName }` and `userErrors { code field }`); `CilChangePassword($currentPassword: String!, $newPassword: String!)` (selects `userErrors { code }` only) |
| `lib/cil/account.ts` (server-only) | `updateNameViaCil(change: { firstName?: string; lastName?: string }): Promise<void>`, `changePasswordViaCil(current: string, next: string): Promise<void>` |
| the two routes | the CIL call wrapped in `withCilFallback('account', cil, legacy, { write: true })`. The legacy function is today's `updateProfile` or `changePassword` call, unchanged |

Rules:
- A PATCH body with `phone` or `defaultShippingAddressId` → `CilSkip('unsupported_input')` **before** any write, so the whole request runs on `lib/ct` and no request is half CIL, half `lib/ct`.
- `INVALID_CURRENT_PASSWORD` must give exactly today's answer for a wrong current password (X0-04 maps it). The rate limiter counts the attempt as today.
- The passwords exist only in local variables. Never log them, never put them in an error.

## 4. Tasks

- [ ] **X5-00 Spike (wave 1).** `experiments/cil/e15-account.mjs`, on a **throwaway customer you register yourself** with an `@example.com` address, never a demo customer. Through the app's own registration in the local dev server, or the seed's tooling if it has a customer helper. Delete it afterwards through the app's account deletion.
  1. `updateProfile` with only `firstName`: is `lastName` kept?
  2. `changePassword` with a wrong current password: which `userErrors` code? With the right one: does the platform sign-in (`lib/ct/auth.ts` `signIn`) work with the new password at once?
  3. After `changePassword`, does the old CIL token still work? Does a CIL password grant with the new password work? (Q-X-12)

  Save `plans/evidence/X5/e15-output.txt` (no passwords, no emails) and answer Q-X-12.

- [ ] **X5-01 Documents and fixtures.** Record both operations: success and `INVALID_CURRENT_PASSWORD`. Record against the throwaway customer, then remove the email from the fixture.

- [ ] **X5-02 Name change.** Switch the PATCH. Tests:
  - `'a name-only PATCH updates through CIL and answers the profile read as today'`
  - `'a PATCH with phone runs entirely on lib/ct'`
  - `'a PATCH with defaultShippingAddressId runs entirely on lib/ct'`
  - `'validation errors answer before any CIL call'`
  - `'the session cookie follows the new name'`
  - `'without a CIL session the PATCH uses lib/ct'`
  - `'a CIL error answers 503 and never runs lib/ct'`

- [ ] **X5-03 Password change.** Switch the POST. Tests:
  - `'a password change goes through CIL'`
  - `'a wrong current password answers as today'`
  - `'the rate limit applies before CIL'`
  - `'the policy check answers before CIL'`
  - `'no password appears in a log line'`

  If X5-00 showed that `changePassword` invalidates the CIL token, also call `startShopperSession` with the new password after success. Test: `'after a password change the shopper keeps a CIL session'`.

- [ ] **X5-04 Browser recipe** (section 6) and evidence.

## 5. Scenarios checklist

- [ ] Same answers: `'a name-only PATCH updates through CIL and answers the profile read as today'`, `'a wrong current password answers as today'`
- [ ] No half writes: `'a PATCH with phone runs entirely on lib/ct'`
- [ ] Guards first: `'the rate limit applies before CIL'`, `'validation errors answer before any CIL call'`
- [ ] Secrets safe: `'no password appears in a log line'`

## 6. Browser recipe

With `CIL_DOMAINS=session,account`, live, as the throwaway customer, at 375 px and 1440 px:
1. Profile tab: change the first name. The greeting in the header changes.
2. Change the phone. It works, through `lib/ct`; the log shows `cil_fallback` `unsupported_input`.
3. Change the password with a wrong current password: the same message as before. Then with the right one: success. Sign out and sign in with the new password.
4. Delete the throwaway customer through the account deletion page.

Save screenshots and a README in `plans/evidence/X5/`.

## 7. Definition of done

All tasks ticked; section 5 ticked; Q-X-12 answered; no demo customer was changed (state this in the README); STATUS `Ready for review`.
