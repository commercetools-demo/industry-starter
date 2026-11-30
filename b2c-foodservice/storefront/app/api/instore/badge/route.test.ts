// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  session: { cartId: 'cart-1' } as { cartId?: string },
  setResult: 'ok' as 'ok' | 'no_cart' | 'no_field',
  setCalls: [] as [string, string][],
}));

vi.mock('@/lib/session', () => ({ getSession: async () => h.session }));
vi.mock('@/lib/ct/instore-badge', () => ({
  setCartBadgeImage: async (cartId: string, url: string) => {
    h.setCalls.push([cartId, url]);
    return h.setResult;
  },
}));

import { POST } from './route';

const STORED = 'https://storage.googleapis.com/malva-badges/badge-cart-1.jpg';

const send = (file: Blob | null) =>
  POST(
    new Request('http://x/api/instore/badge', {
      method: 'POST',
      ...(file ? { body: file, headers: { 'content-type': file.type } } : {}),
    }),
    { params: Promise.resolve({}) },
  );
const jpeg = (bytes = 1000) => new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' });
const answer = (body: unknown, status = 200) => vi.fn().mockImplementation(async () => new Response(JSON.stringify(body), { status }));

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  h.session = { cartId: 'cart-1' };
  h.setResult = 'ok';
  h.setCalls = [];
  vi.stubEnv('APP_MODE', 'instore');
  vi.stubEnv('BADGE_UPLOAD_URL', 'https://upload.example/badges');
  vi.stubEnv('BADGE_UPLOAD_TOKEN', 'tok');
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  warn.mockRestore();
});

describe('POST /api/instore/badge (D-063)', () => {
  it('uploads the photo to the service as the raw body with its Content-Type and the bearer token, and writes the returned URL on the session bag', async () => {
    const upload = answer({ url: STORED });
    vi.stubGlobal('fetch', upload);
    const res = await send(jpeg());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const [url, init] = upload.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://upload.example/badges');
    expect(init.headers).toEqual({ 'content-type': 'image/jpeg', authorization: 'Bearer tok' });
    expect(init.body).toBeInstanceOf(Blob);
    expect((init.body as Blob).size).toBe(1000);
    expect(h.setCalls).toEqual([['cart-1', STORED]]);
  });

  it('never returns the stored URL to the browser and never logs it', async () => {
    vi.stubGlobal('fetch', answer({ url: STORED }));
    const text = await (await send(jpeg())).text();
    expect(text).not.toContain('storage.googleapis');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('storage.googleapis');
  });

  it('is not a route of the website', async () => {
    vi.stubEnv('APP_MODE', 'website');
    expect((await send(jpeg())).status).toBe(404);
  });

  it('needs a bag in the session', async () => {
    h.session = {};
    const res = await send(jpeg());
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: 'cart_not_found' } });
  });

  it('without BADGE_UPLOAD_URL answers 503 badge_upload_unavailable and calls nothing', async () => {
    vi.stubEnv('BADGE_UPLOAD_URL', '');
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const res = await send(jpeg());
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: { code: 'badge_upload_unavailable' } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('a multipart form body is refused by the request guard (415), as on every route', async () => {
    const body = new FormData();
    body.append('file', jpeg(), 'badge.jpg');
    const res = await POST(new Request('http://x/api/instore/badge', { method: 'POST', body }), { params: Promise.resolve({}) });
    expect(res.status).toBe(415);
  });

  it.each([
    ['no file', null],
    ['an empty file', new Blob([], { type: 'image/jpeg' })],
    ['a PDF', new Blob([new Uint8Array(10)], { type: 'application/pdf' })],
    ['a photo over 5 MB', jpeg(5 * 1024 * 1024 + 1)],
  ])('refuses %s with 422 badge_image_invalid', async (_label, file) => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const res = await send(file);
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: { code: 'badge_image_invalid' } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['an error status', answer({ error: 'x' }, 500)],
    ['an answer without a url', answer({ ok: true })],
    ['a non-https url', answer({ url: 'http://insecure.example/b.jpg' })],
    ['a network failure', vi.fn().mockRejectedValue(new Error('down'))],
  ])('the upload service giving %s is 502 badge_upload_failed, and the bag is not touched', async (_label, fetch) => {
    vi.stubGlobal('fetch', fetch);
    const res = await send(jpeg());
    expect(res.status).toBe(502);
    expect(h.setCalls).toEqual([]);
  });

  it('a project type without badgeImageUrl is 503 badge_upload_unavailable; a gone bag is 404', async () => {
    vi.stubGlobal('fetch', answer({ url: STORED }));
    h.setResult = 'no_field';
    expect((await send(jpeg())).status).toBe(503);
    h.setResult = 'no_cart';
    expect((await send(jpeg())).status).toBe(404);
  });

  it('outside production the 502 says why: the service status and the start of its answer, with stored URLs redacted', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response('{"error":"bucket denied","see":"https://console.cloud.google.com/x"}', { status: 403 })));
    const body = (await (await send(jpeg())).json()) as { error: { code: string; debug: Record<string, unknown> } };
    expect(body.error.code).toBe('badge_upload_failed');
    expect(body.error.debug).toEqual({ reason: 'http_status', status: 403, detail: '{"error":"bucket denied","see":"[url]' });
    expect(JSON.stringify(warn.mock.calls)).toContain('bucket denied');
  });

  it('names the fields of an answer without a url, and a network error by its cause', async () => {
    vi.stubGlobal('fetch', answer({ link: 'x', id: 1 }));
    expect(((await (await send(jpeg())).json()) as { error: { debug: { detail: string } } }).error.debug.detail).toBe('no https "url" field; answer has: link, id');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })));
    expect(((await (await send(jpeg())).json()) as { error: { debug: unknown } }).error.debug).toEqual({ reason: 'network', detail: 'fetch failed: ECONNREFUSED' });
  });

  it('production keeps the plain message', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubGlobal('fetch', answer({ error: 'x' }, 500));
    const body = (await (await send(jpeg())).json()) as { error: Record<string, unknown> };
    expect(body.error).toEqual({ code: 'badge_upload_failed', message: 'The badge photo could not be uploaded' });
  });
});
