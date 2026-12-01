// X1: proxy-safe (no 'server-only'). proxy.ts imports this through shopper-upkeep. Signed like malva-session (HS256, jose).
// The signing secret is passed in by the caller. The cookie holds a CIL token, so it is HttpOnly and never read by the browser.
import { SignJWT, jwtVerify } from 'jose';
import type { CilMarket } from '@/lib/cil/identity';

export const SHOPPER_COOKIE = 'malva-cil';

export interface ShopperCookie {
  v: 1;
  token: string;
  /** Epoch seconds when the CIL token expires. */
  exp: number;
  /** The commercetools customer id the session belongs to (compared with malva-session's customerId). */
  cid: string;
  market: CilMarket;
}

const key = (secret: string) => new TextEncoder().encode(secret);

export async function encodeShopperCookie(p: ShopperCookie, secret: string): Promise<string> {
  // The JWT's own exp is left to the claim `exp` below: jose would reject an expired cookie, and an expired one must still decode
  // so getShopperToken can answer 'expired' and the proxy can refresh it. So the lifetime is stored as `until`, not `exp`.
  return new SignJWT({ v: p.v, token: p.token, until: p.exp, cid: p.cid, market: p.market })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .sign(key(secret));
}

const isMarket = (m: unknown): m is CilMarket =>
  !!m && typeof m === 'object' && ['locale', 'currency', 'country'].every((k) => typeof (m as Record<string, unknown>)[k] === 'string');

/** null for a missing, tampered or malformed value (never throws). */
export async function decodeShopperCookie(value: string | undefined, secret: string): Promise<ShopperCookie | null> {
  if (!value || !secret) return null;
  try {
    const { payload } = await jwtVerify(value, key(secret), { algorithms: ['HS256'] });
    if (payload.v !== 1 || typeof payload.token !== 'string' || typeof payload.until !== 'number' || typeof payload.cid !== 'string' || !isMarket(payload.market)) {
      return null;
    }
    return { v: 1, token: payload.token, exp: payload.until, cid: payload.cid, market: payload.market };
  } catch {
    return null;
  }
}

export function shopperCookieOptions(exp: number, nowSeconds: number) {
  return {
    httpOnly: true as const,
    sameSite: 'lax' as const,
    path: '/' as const,
    secure: process.env.NODE_ENV !== 'development',
    maxAge: Math.max(0, exp - nowSeconds),
  };
}
