// X0: proxy-safe (no 'server-only', no next/headers, no @/lib/env). Uses cilUrlsFromEnv, never cilUrls.
import { CilError } from '@/lib/cil/errors';
import { cilUrlsFromEnv } from '@/lib/cil/urls';

export interface CilMarket { locale: string; currency: string; country: string }
export interface CilSession { token: string; exp: number; identity: 'anonymous' | 'customer' }

const TIMEOUT_MS = 2500;

async function call(path: string, method: string, body: unknown, token?: string): Promise<Response> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  try {
    return await fetch(`${cilUrlsFromEnv().identity}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch (e) {
    const name = (e as { name?: string })?.name;
    throw new CilError(name === 'AbortError' || name === 'TimeoutError' ? 'timeout' : 'network');
  }
}

async function readSession(res: Response): Promise<CilSession> {
  if (res.status === 400 || res.status === 401) throw new CilError('unauthenticated', res.status);
  if (!res.ok) throw new CilError('http', res.status);
  const j = (await res.json().catch(() => null)) as { token?: unknown; expires_in?: unknown; identity?: unknown } | null;
  if (!j || typeof j.token !== 'string' || typeof j.expires_in !== 'number') throw new CilError('http', res.status);
  return {
    token: j.token,
    exp: Math.floor(Date.now() / 1000) + j.expires_in,
    identity: j.identity === 'customer' ? 'customer' : 'anonymous',
  };
}

export async function mintAnonymous(market: CilMarket): Promise<CilSession> {
  const res = await call('/session', 'POST', { grant_type: 'anonymous', ...market });
  // A 400 here is not a credential problem; do not report it as one.
  if (res.status === 400) throw new CilError('http', 400);
  return readSession(res);
}

/** Mints an anonymous session, then upgrades it with the password grant (the measured path, e05 and e11). The email and password are never logged or put in an error. */
export async function signInWithPassword(input: { email: string; password: string; market: CilMarket }): Promise<CilSession> {
  const anon = await mintAnonymous(input.market);
  const res = await call(
    '/session',
    'POST',
    { grant_type: 'password', email: input.email, password: input.password, ...input.market },
    anon.token,
  );
  return readSession(res);
}

/** Best-known request (Bearer token, grant_type refresh). Spike X1-00 confirms or corrects it. */
export async function refreshSession(token: string): Promise<CilSession> {
  const res = await call('/session', 'POST', { grant_type: 'refresh' }, token);
  return readSession(res);
}

/** PATCH /session returns a NEW token for the new presentment; the old token keeps the old market (measured in X0-09). Store the returned session. */
export async function patchPresentment(token: string, market: CilMarket): Promise<CilSession> {
  return readSession(await call('/session', 'PATCH', market, token));
}

/** PUT /session/scope returns a NEW token that carries the Store scope (measured in X2-00, e13b); the old token stays unscoped. */
export async function setStoreScope(token: string, storeKey: string): Promise<CilSession> {
  return readSession(await call('/session/scope', 'PUT', { storeKey }, token));
}

/** Never throws: logs `cil_revoke_failed` with the HTTP status only. */
export async function revokeSession(token: string): Promise<void> {
  try {
    const res = await call('/session', 'DELETE', undefined, token);
    if (!res.ok) console.info(JSON.stringify({ evt: 'cil_revoke_failed', status: res.status }));
  } catch {
    console.info(JSON.stringify({ evt: 'cil_revoke_failed', status: 'network' }));
  }
}
