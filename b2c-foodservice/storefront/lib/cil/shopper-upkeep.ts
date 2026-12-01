// X1-07: proxy-safe (imports only identity, shopper-cookie and errors; no 'server-only', no next/headers, no @/lib/env).
// proxy.ts calls this on page requests only. At most one CIL call per page in the common case, and none when nothing is due.
import { CilError } from '@/lib/cil/errors';
import { patchPresentment, refreshSession, type CilMarket } from '@/lib/cil/identity';
import { decodeShopperCookie, type ShopperCookie } from '@/lib/cil/shopper-cookie';

/**
 * Refresh a token when less than 24 hours are left. Measured in X1-00 (e12): a refresh gives a NEW token with a full
 * 172,800 s (2 days) lifetime, so a session that is used at least once every 24 hours never lapses.
 */
export const REFRESH_WINDOW_SECONDS = 86_400;
/** A slow CIL never blocks a page longer than this (DX-14). */
export const UPKEEP_TIMEOUT_MS = 2500;

export interface UpkeepInput {
  cookieValue: string | undefined;
  secret: string;
  /** The `customerId` of malva-session; undefined for a guest. */
  sessionCustomerId: string | undefined;
  /** The market of the URL the page is rendered for. */
  urlMarket: CilMarket;
  nowSeconds?: number;
  timeoutMs?: number;
}

export type UpkeepResult = { set?: ShopperCookie; delete?: true } | null;

class Timeout extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Timeout()), ms);
  });
  return Promise.race([p, limit]).finally(() => clearTimeout(timer));
}

export async function upkeepShopperCookie(input: UpkeepInput): Promise<UpkeepResult> {
  const c = await decodeShopperCookie(input.cookieValue, input.secret);
  if (!c) return null;
  if (!input.sessionCustomerId || c.cid !== input.sessionCustomerId) return { delete: true };

  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const ms = input.timeoutMs ?? UPKEEP_TIMEOUT_MS;
  let cur = c;
  let changed = false;

  if (c.exp - now < REFRESH_WINDOW_SECONDS) {
    try {
      const s = await withTimeout(refreshSession(c.token), ms);
      cur = { ...cur, token: s.token, exp: s.exp };
      changed = true;
    } catch (e) {
      if (e instanceof CilError && e.kind === 'unauthenticated') return { delete: true };
      // Anything else (network, timeout, 5xx): keep the cookie and try again on the next page.
    }
  }

  if (cur.market.locale !== input.urlMarket.locale) {
    try {
      const s = await withTimeout(patchPresentment(cur.token, input.urlMarket), ms);
      cur = { ...cur, token: s.token, exp: s.exp, market: input.urlMarket };
      changed = true;
    } catch {
      return { delete: true };
    }
  }

  return changed ? { set: cur } : null;
}
