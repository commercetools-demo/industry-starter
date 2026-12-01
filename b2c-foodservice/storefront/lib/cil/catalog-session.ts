import 'server-only';
import { BRANDS, type BrandSlug } from '@/lib/brands';
import { CilError } from '@/lib/cil/errors';
import { mintAnonymous, setStoreScope, type CilMarket, type CilSession } from '@/lib/cil/identity';

export type CatalogScope = BrandSlug | 'all';

/** A cached session is replaced this long before it expires (DX-03). */
const REMINT_BEFORE_SECONDS = 600;

/** One entry per scope and market. The stored promise is the single flight: concurrent callers share it. */
const sessions = new Map<string, Promise<CilSession>>();

const keyOf = (scope: CatalogScope, m: CilMarket) => `${scope}|${m.locale}|${m.currency}|${m.country}`;
const nowSeconds = () => Math.floor(Date.now() / 1000);

async function mint(scope: CatalogScope, market: CilMarket): Promise<CilSession> {
  const s = await mintAnonymous(market);
  // The scope call returns a new token; only that one is scoped.
  return scope === 'all' ? s : setStoreScope(s.token, BRANDS[scope].cilStoreKey);
}

function start(key: string, scope: CatalogScope, market: CilMarket): Promise<CilSession> {
  const p = mint(scope, market);
  sessions.set(key, p);
  // A failed mint is removed at once, so the next request retries.
  p.catch(() => {
    if (sessions.get(key) === p) sessions.delete(key);
  });
  return p;
}

async function entry(scope: CatalogScope, market: CilMarket): Promise<CilSession> {
  const key = keyOf(scope, market);
  const hit = sessions.get(key);
  if (!hit) return start(key, scope, market);
  const s = await hit;
  if (s.exp - nowSeconds() > REMINT_BEFORE_SECONDS) return s;
  // Stale: the first caller to get here replaces it; later callers find the new promise (identity check).
  const again = sessions.get(key);
  if (again && again !== hit) return again;
  return start(key, scope, market);
}

/** A cached anonymous CIL session for the scope and market (DX-03). Re-minted 600 s before expiry. One mint at a time per key. */
export async function getCatalogToken(scope: CatalogScope, market: CilMarket): Promise<string> {
  return (await entry(scope, market)).token;
}

/** Runs fn with the token. On CilError 'unauthenticated' it drops the cached session and retries once with a fresh one. */
export async function withCatalogToken<T>(scope: CatalogScope, market: CilMarket, fn: (token: string) => Promise<T>): Promise<T> {
  const token = await getCatalogToken(scope, market);
  try {
    return await fn(token);
  } catch (e) {
    if (!(e instanceof CilError) || e.kind !== 'unauthenticated') throw e;
    sessions.delete(keyOf(scope, market));
    return fn(await getCatalogToken(scope, market));
  }
}

/** Tests only. */
export function resetCatalogSessionsForTest(): void {
  sessions.clear();
}
