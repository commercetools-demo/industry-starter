import 'server-only';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import { cilEnabled } from '@/lib/cil/config';
import { CilError, CilSkip } from '@/lib/cil/errors';
import { patchPresentment, revokeSession, signInWithPassword, type CilMarket } from '@/lib/cil/identity';
import { SHOPPER_COOKIE, decodeShopperCookie, encodeShopperCookie, shopperCookieOptions } from '@/lib/cil/shopper-cookie';
import { getEnv } from '@/lib/env';
import { getSession } from '@/lib/session';

const nowSeconds = () => Math.floor(Date.now() / 1000);

async function readCookie() {
  const store = await cookies();
  return decodeShopperCookie(store.get(SHOPPER_COOKIE)?.value, getEnv().SESSION_SECRET);
}

async function setCookie(res: NextResponse, c: { token: string; exp: number; cid: string; market: CilMarket }): Promise<void> {
  const value = await encodeShopperCookie({ v: 1, ...c }, getEnv().SESSION_SECRET);
  res.cookies.set(SHOPPER_COOKIE, value, shopperCookieOptions(c.exp, nowSeconds()));
}

function deleteCookie(res: NextResponse): void {
  res.cookies.set(SHOPPER_COOKIE, '', { ...shopperCookieOptions(0, 0), maxAge: 0 });
}

const failureKind = (e: unknown) => (e instanceof CilError ? e.kind : 'unknown');

/**
 * The signed-in customer's CIL token for this request.
 * Throws CilSkip('no_session') when the shopper is a guest, the cookie is missing or the `session` domain is off;
 * CilSkip('other_customer') when the cookie's cid differs from the app session's customerId;
 * CilSkip('expired') when exp is in the past. Never calls CIL itself (proxy.ts refreshes).
 */
export async function getShopperToken(): Promise<string> {
  if (!cilEnabled('session')) throw new CilSkip('no_session');
  const session = await getSession();
  if (!session.customerId) throw new CilSkip('no_session');
  const c = await readCookie();
  if (!c) throw new CilSkip('no_session');
  if (c.cid !== session.customerId) throw new CilSkip('other_customer');
  if (c.exp <= nowSeconds()) throw new CilSkip('expired');
  return c.token;
}

/** After a successful platform sign-in. Never throws: on any CIL failure logs cil_companion_failed and sets nothing. */
export async function startShopperSession(
  res: NextResponse,
  input: { email: string; password: string; customerId: string; market: CilMarket },
): Promise<NextResponse> {
  if (!cilEnabled('session')) return res;
  try {
    const s = await signInWithPassword({ email: input.email, password: input.password, market: input.market });
    await setCookie(res, { token: s.token, exp: s.exp, cid: input.customerId, market: input.market });
  } catch (e) {
    console.info(JSON.stringify({ evt: 'cil_companion_failed', step: 'start', kind: failureKind(e) }));
  }
  return res;
}

/**
 * After a password change (X5, Q-X-12: the platform ends every CIL token of the customer). Signs in again with the new password.
 * On failure the stale cookie is deleted, so the shopper simply has no CIL session and `lib/ct` answers. Never throws.
 */
export async function renewShopperSession(
  res: NextResponse,
  input: { email: string; password: string; customerId: string; market: CilMarket },
): Promise<NextResponse> {
  if (!cilEnabled('session')) return res;
  try {
    const s = await signInWithPassword({ email: input.email, password: input.password, market: input.market });
    await setCookie(res, { token: s.token, exp: s.exp, cid: input.customerId, market: input.market });
  } catch (e) {
    console.info(JSON.stringify({ evt: 'cil_companion_failed', step: 'renew', kind: failureKind(e) }));
    deleteCookie(res);
  }
  return res;
}

/** At sign-out. Revokes (best effort) and deletes the cookie. Never throws. */
export async function endShopperSession(res: NextResponse): Promise<NextResponse> {
  try {
    const c = await readCookie();
    if (c) await revokeSession(c.token);
  } catch {
    // Best effort: the cookie is deleted below either way.
  }
  deleteCookie(res);
  return res;
}

/** After a market change. PATCHes presentment (which returns a new token) and rewrites the cookie. On failure deletes the cookie (DX-12). */
export async function syncShopperMarket(res: NextResponse, market: CilMarket): Promise<NextResponse> {
  try {
    const c = await readCookie();
    if (!c) return res;
    const s = await patchPresentment(c.token, market);
    await setCookie(res, { token: s.token, exp: s.exp, cid: c.cid, market });
  } catch (e) {
    console.info(JSON.stringify({ evt: 'cil_companion_failed', step: 'market', kind: failureKind(e) }));
    deleteCookie(res);
  }
  return res;
}
