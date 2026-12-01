// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { batchProjection } from './batch';
import { ctGet, query, resetTokenCacheForTest } from './ct';
import { PID, PID2, makeCtx, stubFetch } from './test-helpers';

beforeEach(() => {
  resetTokenCacheForTest();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllGlobals());

describe('ctGet', () => {
  it('the token is fetched once and reused until 60 s before expiry', async () => {
    const f = stubFetch(() => ({ body: {} }), 3600);
    const ctx = makeCtx();
    await ctGet(ctx, '/a');
    await ctGet(ctx, '/b');
    expect(f.tokens()).toBe(1);
    ctx.time += (3600 - 30) * 1000; // inside the last 60 s
    await ctGet(ctx, '/c');
    expect(f.tokens()).toBe(2);
  });

  it('sends the configured scope and no secret in the URL', async () => {
    let seen: URL | undefined;
    vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
      const u = new URL(String(input));
      if (u.pathname === '/oauth/token') {
        seen = u;
        expect(String(init?.body)).toContain('scope=view_products%3Aproj');
        return new Response(JSON.stringify({ access_token: 't', expires_in: 100 }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    });
    await ctGet(makeCtx(), '/a');
    expect(seen?.search).toBe('');
  });

  it('a slow commercetools answer is aborted after 1500 ms', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('fetch', (input: string | URL, init?: RequestInit) => {
        if (new URL(String(input)).pathname === '/oauth/token') {
          return Promise.resolve(new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }), { status: 200 }));
        }
        return new Promise((_ok, fail) => init?.signal?.addEventListener('abort', () => fail(new Error('aborted'))));
      });
      const p = ctGet(makeCtx(), '/slow').catch((e: Error) => e.message);
      await vi.advanceTimersByTimeAsync(1600);
      expect(await p).toBe('malva_upstream');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a non-2xx answer throws ct_<status> without the body', async () => {
    stubFetch(() => ({ status: 403, body: { message: 'secret detail 12345' } }));
    const err = await ctGet(makeCtx(), '/x').catch((e: Error) => e);
    expect((err as Error).message).toBe('ct_403');
    expect(String(err)).not.toContain('secret detail');
  });

  it('a missing config key throws malva_config_missing', async () => {
    stubFetch(() => ({ body: {} }));
    const ctx = makeCtx({ config: {} });
    await expect(ctGet(ctx, '/x')).rejects.toThrow('malva_config_missing');
  });

  it('logs the path without its query and never a token', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    stubFetch(() => ({ body: {} }));
    await ctGet(makeCtx(), '/reviews?where=secret');
    const lines = log.mock.calls.map((c) => String(c[0])).join('\n');
    expect(lines).toContain('"path":"/reviews"');
    expect(lines).not.toContain('secret');
    expect(lines).not.toContain('tok');
  });
});

describe('query', () => {
  it('encodes every key and value and repeats array keys', () => {
    expect(query({ where: 'a b"c', sort: ['x desc', 'y asc'], limit: 5, skip: undefined })).toBe(
      '?where=a%20b%22c&sort=x%20desc&sort=y%20asc&limit=5',
    );
    expect(query({})).toBe('');
  });
});

describe('batchProjection', () => {
  const projection = (id: string) => ({ id, masterVariant: { id: 1, sku: `S-${id.slice(0, 2)}` } });

  it('24 concurrent projection requests make one fetch', async () => {
    const ids = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`);
    const f = stubFetch((url) => {
      const asked = [...url.searchParams.get('where')!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
      return { body: { results: asked.map(projection) } };
    });
    const ctx = makeCtx();
    const out = await Promise.all(ids.map((id) => batchProjection(ctx, id)));
    expect(f.calls).toHaveLength(1);
    expect(out.every((p, i) => p?.id === ids[i])).toBe(true);
  });

  it('more than 50 ids are split into chunks of 50', async () => {
    const ids = Array.from({ length: 120 }, (_, i) => `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`);
    const f = stubFetch((url) => {
      const asked = [...url.searchParams.get('where')!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
      expect(asked.length).toBeLessThanOrEqual(50);
      return { body: { results: asked.map(projection) } };
    });
    await Promise.all(ids.map((id) => batchProjection(makeCtx(), id)));
    expect(f.calls).toHaveLength(3);
  });

  it('an id that is not a UUID resolves to null without a fetch', async () => {
    const f = stubFetch(() => ({ body: { results: [] } }));
    expect(await batchProjection(makeCtx(), 'x" or 1=1')).toBeNull();
    expect(f.calls).toHaveLength(0);
  });

  it('an id the API does not return resolves to null; an upstream error rejects every caller', async () => {
    stubFetch(() => ({ body: { results: [projection(PID)] } }));
    const [a, b] = await Promise.all([batchProjection(makeCtx(), PID), batchProjection(makeCtx(), PID2)]);
    expect(a?.id).toBe(PID);
    expect(b).toBeNull();
    stubFetch(() => ({ status: 500, body: {} }));
    const results = await Promise.allSettled([batchProjection(makeCtx(), PID), batchProjection(makeCtx(), PID2)]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
  });
});
