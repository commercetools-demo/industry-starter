# X1 evidence: session companion

- `e12-output.txt`: live spike (experiments/cil/e12-session-refresh.mjs). `POST /session {grant_type:'refresh'}` with the old token as Bearer returns a NEW token with the full 172,800 s lifetime (customer and anonymous). `PATCH /session` also returns a new token. After `DELETE /session` refresh is 401, but the revoked access token still answers `viewer` (Q-X-15). Password grant works without an anonymous bearer (Q-X-16).
- Unit and route tests: `lib/cil/shopper-cookie.test.ts`, `shopper.test.ts`, `shopper-upkeep.test.ts`, `companion-routes.test.ts`, `clients.test.ts` (refresh request).
- Not covered here: the browser recipe against live CIL (needs a signed-in session and CIL_DOMAINS=session); run `node scripts/cil/smoke.mjs` and sign in on a dev server to see `malva-cil` set.
