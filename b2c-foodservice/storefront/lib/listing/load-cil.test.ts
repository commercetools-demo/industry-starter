// @vitest-environment node
// X2-06: the listing page on CIL, and the fallback to lib/ct. The CIL search call itself is mocked; the lib/ct side is the same fake as load.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from 'use-intl';
import enUS from '@/messages/en-US.json';
import { CilError, CilSkip } from '@/lib/cil/errors';

vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NEXT_NOT_FOUND'); } }));
vi.mock('next-intl/server', () => ({
  getTranslations: async ({ locale, namespace }: { locale: string; namespace: string }) =>
    createTranslator({ locale, messages: enUS, namespace } as never),
}));

const h = vi.hoisted(() => ({ cil: vi.fn(), ctSearches: 0 }));
const cat = (id: string, key: string, slug: string, name: string) => ({
  id, key, name: { 'en-US': name }, slug: { 'en-US': slug }, orderHint: '0.1',
});
vi.mock('@/lib/ct/client', () => ({
  apiRoot: {
    get: () => ({ execute: async () => ({ body: { languages: ['en-US'], countries: ['US'], currencies: ['USD'] } }) }),
    categories: () => ({ get: () => ({ execute: async () => ({ body: { results: [cat('c-pods', 'mcf-cat-pods', 'pods', 'Pods')] } }) }) }),
    channels: () => ({ get: () => ({ execute: async () => ({ body: { results: [] } }) }) }),
    productTypes: () => ({ get: () => ({ execute: async () => ({ body: { results: [] } }) }) }),
    products: () => ({ search: () => ({ post: () => ({ execute: async () => { h.ctSearches += 1; return { body: { total: 0, results: [], facets: [] } }; } }) }) }),
    productProjections: () => ({ get: () => ({ execute: async () => ({ body: { results: [] } }) }) }),
  },
}));
vi.mock('@/lib/session', () => ({ getSession: async () => ({}) }));
vi.mock('@/lib/ct/product-selections', () => ({ getSelectionId: async () => '' }));
vi.mock('@/lib/cil/catalog/listing', () => ({ searchListingViaCil: h.cil }));

import { loadCount, loadListing } from '@/lib/listing/load';

const item = { id: 'p1', slug: 'x', name: 'X' };
const listing = (extra: object = {}) => ({ total: 1, items: [item], facets: [{ name: 'roast', buckets: [{ key: 'light', count: 1 }] }], page: 1, pageCount: 1, ...extra });

beforeEach(() => {
  h.cil.mockReset();
  h.ctSearches = 0;
  vi.stubEnv('CIL_DOMAINS', 'catalog');
  vi.spyOn(console, 'info').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllEnvs());

describe('listing on CIL', () => {
  it('serves the page from CIL and never calls Product Search', async () => {
    h.cil.mockResolvedValue(listing());
    const r = await loadListing({ locale: 'en-US', scope: 'shop', searchParams: {} });
    expect(r.kind === 'ok' && r.items).toEqual([item]);
    expect(r.kind === 'ok' && r.groups.map((g) => g.name)).toEqual(['roast']);
    expect(h.ctSearches).toBe(0);
  });
  it('passes the category slug and brand', async () => {
    h.cil.mockResolvedValue(listing());
    await loadListing({ locale: 'en-US', scope: 'category', slug: 'pods', searchParams: {} });
    expect(h.cil.mock.calls[0]![0]).toMatchObject({ categorySlug: 'pods', scope: 'category', brand: 'malva-coffee' });
  });
  it('a CilSkip falls back to lib/ct once', async () => {
    h.cil.mockRejectedValue(new CilSkip('unsupported_filter'));
    await loadListing({ locale: 'en-US', scope: 'shop', searchParams: {} });
    expect(h.ctSearches).toBe(1);
  });
  it('a CilError on a read falls back to lib/ct', async () => {
    h.cil.mockRejectedValue(new CilError('timeout'));
    await loadListing({ locale: 'en-US', scope: 'shop', searchParams: {} });
    expect(h.ctSearches).toBe(1);
  });
  it('a page past the last one redirects', async () => {
    h.cil.mockResolvedValue(listing({ total: 30, page: 5, pageCount: 2, redirectToPage: 2, items: [] }));
    const r = await loadListing({ locale: 'en-US', scope: 'shop', searchParams: { page: '5' } });
    expect(r).toEqual({ kind: 'redirect', href: expect.stringContaining('page=2') });
  });
  it('with the catalog domain off CIL is never called', async () => {
    vi.stubEnv('CIL_DOMAINS', '');
    await loadListing({ locale: 'en-US', scope: 'shop', searchParams: {} });
    expect(h.cil).not.toHaveBeenCalled();
    expect(h.ctSearches).toBe(1);
  });
  it('the count comes from CIL too, and falls back', async () => {
    h.cil.mockResolvedValueOnce(listing({ total: 7, items: [] }));
    expect(await loadCount({ locale: 'en-US', scopeParam: 'shop', searchParams: {} })).toEqual({ total: 7 });
    h.cil.mockRejectedValueOnce(new CilError('http', 500));
    await loadCount({ locale: 'en-US', scopeParam: 'shop', searchParams: {} });
    expect(h.ctSearches).toBe(1);
  });
});
