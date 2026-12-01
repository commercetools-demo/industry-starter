import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'graphql';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import { cilQuery } from '@/lib/cil/graphql';
import { CilError } from '@/lib/cil/errors';
import { mintAnonymous, patchPresentment, refreshSession, revokeSession, setStoreScope, signInWithPassword } from '@/lib/cil/identity';

const DOC = parse('query CilViewer($x: String) { viewer { locale } }') as TypedDocumentNode<{ viewer: { locale: string } }, { x?: string }>;
const MARKET = { locale: 'en-US', currency: 'USD', country: 'US' };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let fetchMock: ReturnType<typeof vi.fn>;
let info: { mock: { calls: unknown[][] }; mockRestore(): void };

beforeEach(() => {
  const env: Record<string, string> = {
    CTP_PROJECT_KEY: 'p', EXPECTED_PROJECT_KEY: 'p', CTP_AUTH_URL: 'https://a.example', CTP_API_URL: 'https://b.example',
    CTP_CLIENT_ID: 'id', CTP_CLIENT_SECRET: 'secret', CTP_SCOPES: 's', SESSION_SECRET: 'x'.repeat(40), CIL_PROJECT_KEY: 'p',
  };
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  info = vi.spyOn(console, 'info').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  info.mockRestore();
});

describe('cilQuery', () => {
  it('sends operationName, the printed query and the bearer token', async () => {
    fetchMock.mockResolvedValue(json({ data: { viewer: { locale: 'en-US' } } }));
    const data = await cilQuery(DOC, { x: 'v' }, { token: 'tok123' });
    expect(data.viewer.locale).toBe('en-US');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://graphql.integration-layer.us-central1.gcp.commercetools.com/p/main/graphql');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer tok123');
    const body = JSON.parse(init.body as string);
    expect(body.operationName).toBe('CilViewer');
    expect(body.query).toContain('query CilViewer');
    expect(body.variables).toEqual({ x: 'v' });
  });

  it('a 401 becomes an unauthenticated CilError', async () => {
    fetchMock.mockResolvedValue(json({}, 401));
    await expect(cilQuery(DOC, {}, { token: 't' })).rejects.toMatchObject({ kind: 'unauthenticated', status: 401 });
  });

  it('a 500 becomes an http CilError with the status', async () => {
    fetchMock.mockResolvedValue(json({}, 500));
    await expect(cilQuery(DOC, {}, { token: 't' })).rejects.toMatchObject({ kind: 'http', status: 500 });
  });

  it('errors with SESSION_MISSING_PRESENTMENT become missing_presentment', async () => {
    fetchMock.mockResolvedValue(json({ errors: [{ message: 'm', extensions: { code: 'SESSION_MISSING_PRESENTMENT' } }] }));
    await expect(cilQuery(DOC, {}, { token: 't' })).rejects.toMatchObject({ kind: 'missing_presentment' });
  });

  it('UNAUTHENTICATED and other codes are classified', async () => {
    fetchMock.mockResolvedValueOnce(json({ errors: [{ extensions: { code: 'UNAUTHENTICATED' } }] }));
    await expect(cilQuery(DOC, {}, { token: 't' })).rejects.toMatchObject({ kind: 'unauthenticated' });
    fetchMock.mockResolvedValueOnce(json({ errors: [{ extensions: { code: 'A' } }, { extensions: { code: 'B' } }] }));
    await expect(cilQuery(DOC, {}, { token: 't' })).rejects.toMatchObject({ kind: 'graphql', codes: ['A', 'B'] });
  });

  it('userErrors are returned as data', async () => {
    fetchMock.mockResolvedValue(json({ data: { viewer: { locale: 'x' }, userErrors: [{ code: 'UNKNOWN_SKU' }] } }));
    const data = (await cilQuery(DOC, {}, { token: 't' })) as unknown as { userErrors: unknown[] };
    expect(data.userErrors).toHaveLength(1);
  });

  it('a slow answer becomes a timeout CilError', async () => {
    fetchMock.mockImplementation(
      (_u: string, init: RequestInit) =>
        new Promise((_res, rej) => init.signal!.addEventListener('abort', () => rej(init.signal!.reason))),
    );
    await expect(cilQuery(DOC, {}, { token: 't', timeoutMs: 20 })).rejects.toMatchObject({ kind: 'timeout' });
  });

  it('a fetch TypeError becomes a network CilError', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await expect(cilQuery(DOC, {}, { token: 't' })).rejects.toBeInstanceOf(CilError);
  });

  it('the log line has no token and no variables', async () => {
    fetchMock.mockResolvedValue(json({ data: { viewer: { locale: 'en-US' } } }));
    await cilQuery(DOC, { x: 'secret-variable' }, { token: 'secret-token' });
    const lines = info.mock.calls.map((c) => String(c[0]));
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({ evt: 'cil_call', op: 'CilViewer', status: 200 });
    expect(lines[0]).not.toContain('secret-token');
    expect(lines[0]).not.toContain('secret-variable');
  });
});

describe('identity', () => {
  it('mintAnonymous sends grant_type anonymous with the market and computes exp', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    fetchMock.mockResolvedValue(json({ token: 'a1', expires_in: 10799, identity: 'anonymous' }));
    const s = await mintAnonymous(MARKET);
    vi.useRealTimers();
    expect(s).toEqual({ token: 'a1', exp: Math.floor(Date.parse('2026-01-01T00:00:00Z') / 1000) + 10799, identity: 'anonymous' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://auth.integration-layer.us-central1.gcp.commercetools.com/p/main/session');
    expect(JSON.parse(init.body as string)).toEqual({ grant_type: 'anonymous', ...MARKET });
    expect((init.headers as Record<string, string>).authorization).toBeUndefined();
  });

  it('signInWithPassword mints anonymous first, then upgrades with the bearer', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ token: 'a1', expires_in: 10799, identity: 'anonymous' }))
      .mockResolvedValueOnce(json({ token: 'c1', expires_in: 172799, identity: 'customer' }));
    const s = await signInWithPassword({ email: 'e@x.com', password: 'pw', market: MARKET });
    expect(s.identity).toBe('customer');
    const second = fetchMock.mock.calls[1] as [string, RequestInit];
    expect((second[1].headers as Record<string, string>).authorization).toBe('Bearer a1');
    expect(JSON.parse(second[1].body as string)).toMatchObject({ grant_type: 'password', email: 'e@x.com', password: 'pw' });
  });

  it('a 401 on the password grant is an unauthenticated CilError without the email', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ token: 'a1', expires_in: 10799, identity: 'anonymous' }))
      .mockResolvedValueOnce(json({}, 401));
    const err = (await signInWithPassword({ email: 'private@x.com', password: 'hunter2', market: MARKET }).catch((e) => e)) as CilError;
    expect(err).toBeInstanceOf(CilError);
    expect(err.kind).toBe('unauthenticated');
    expect(JSON.stringify([err.message, err.codes, err.status])).not.toContain('private@x.com');
    expect(info.mock.calls.flat().join(' ')).not.toContain('hunter2');
  });

  it('patchPresentment returns the new session (PATCH gives a new token)', async () => {
    fetchMock.mockResolvedValue(json({ token: 'a2', expires_in: 10799, identity: 'anonymous' }));
    const s = await patchPresentment('a1', { locale: 'en-CA', currency: 'CAD', country: 'CA' });
    expect(s.token).toBe('a2');
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe('PATCH');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer a1');
  });

  it('setStoreScope returns the new scoped session', async () => {
    fetchMock.mockResolvedValue(json({ token: 's2', expires_in: 10799, identity: 'anonymous' }));
    const s = await setStoreScope('a1', 'mcf-brand-malva-drinks');
    expect(s.token).toBe('s2');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/session\/scope$/);
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body as string)).toEqual({ storeKey: 'mcf-brand-malva-drinks' });
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer a1');
  });

  it('refreshSession sends the documented refresh request', async () => {
    fetchMock.mockResolvedValue(json({ token: 'r2', expires_in: 172800, identity: 'customer' }));
    const s = await refreshSession('old-tok');
    expect(s.token).toBe('r2');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://auth.integration-layer.us-central1.gcp.commercetools.com/p/main/session');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer old-tok');
    expect(JSON.parse(init.body as string)).toEqual({ grant_type: 'refresh' });
  });

  it('revokeSession never throws', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(revokeSession('t')).resolves.toBeUndefined();
    fetchMock.mockResolvedValueOnce(json({}, 500));
    await expect(revokeSession('t')).resolves.toBeUndefined();
    expect(info.mock.calls.map((c) => String(c[0])).join(' ')).toContain('cil_revoke_failed');
  });
});
