# X5 profile name and password through CIL: evidence

Switch: `CIL_DOMAINS=session,catalog,lists,account`. Live project `spec-test-b2c-food`. Both the spike and the live check used a throwaway customer with an `@example.com` address, registered and deleted by the script. **No demo customer was changed.**

## What was built
- `lib/cil/account.ts` (`updateNameViaCil`, `changePasswordViaCil`), `lib/cil/documents/account.graphql`.
- `PATCH /api/account/profile`: a name-only change goes through CIL, then the profile is read with `getProfile` as before. A change with a phone or default address runs entirely on `lib/ct` (logged as `cil_fallback` `unsupported_input`).
- `POST /api/account/password`: rate limit and policy first, then CIL. A wrong current password answers `400 current_password_invalid` as today.
- `renewShopperSession` (`lib/cil/shopper.ts`): after a password change, signs in to CIL again with the new password.

## Spike results (`e15-output.txt`)
| Question | Answer |
| --- | --- |
| `updateProfile` with only `firstName`: is `lastName` kept? | Yes |
| `changePassword` with a wrong current password | `INVALID_CURRENT_PASSWORD` on field `currentPassword` |
| Platform sign-in after the change | Old password 401, new password 200, at once |
| Old CIL token after the change (Q-X-12) | Refused (`INVALID_TOKEN`). A new CIL sign-in with the new password works |

## Live check through the app (`live-account.mjs`)
| Step | Result |
| --- | --- |
| Register | 201, session and CIL cookies set |
| Change first name | 200, name updated through CIL, last name kept |
| Change phone | Runs on `lib/ct` (422 `no_address`, the customer has no address) |
| Wrong current password | 400 `current_password_invalid` |
| Right current password | 200, CIL session still works afterwards |
| Sign in with old / new password | 401 / 200 |
| Delete the throwaway customer | 200 |

Unit tests: `app/api/account/profile/account-cil-routes.test.ts` (16) and two new `renewShopperSession` tests.
