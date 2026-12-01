// @vitest-environment node
// X2-09: the related strips on CIL. The CIL search is mocked; lib/ct is mocked to prove the fallback.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CilError, CilSkip } from '@/lib/cil/errors';
import type { Category, ProductSummary } from '@/lib/types';

const h = vi.hoisted(() => ({ cil: vi.fn(), search: vi.fn(), projections: vi.fn() }));
vi.mock('@/lib/ct/categories', () => ({ getCategoryTree: async () => TREE }));
vi.mock('@/lib/ct/channels', () => ({ getStoresForCountry: async () => [] }));
vi.mock('@/lib/ct/search', () => ({ searchProducts: h.search }));
vi.mock('@/lib/ct/products', () => ({ getListingProjections: h.projections }));
vi.mock('@/lib/session', () => ({ getSession: async () => ({}) }));
vi.mock('@/lib/cil/catalog/listing', () => ({ searchListingViaCil: h.cil }));

const TREE: Category[] = [
  {
    id: 'c-pods', key: 'mcf-cat-pods', name: 'Pods', slug: 'pods', children: [
      { id: 'c-orig', key: 'mcf-cat-pods-original', name: 'Original', slug: 'original-pods', parentId: 'c-pods', children: [] },
    ],
  },
  { id: 'c-mach', key: 'mcf-cat-machines', name: 'Machines', slug: 'machines', children: [] },
];

import { getCompatibleCapsules, getRelatedProducts } from '@/lib/related';

const ctx = { locale: 'en-US', country: 'US', currency: 'USD' };
const product = { id: 'self', breadcrumb: [{ id: 'c-pods', name: 'Pods', slug: 'pods' }, { id: 'c-orig', name: 'Original', slug: 'original-pods' }] };
const cards = (...ids: string[]) => ({ items: ids.map((id) => ({ id }) as ProductSummary) });

beforeEach(() => {
  vi.stubEnv('CIL_DOMAINS', 'catalog');
  vi.spyOn(console, 'info').mockImplementation(() => {});
  h.cil.mockReset();
  h.search.mockReset().mockResolvedValue({ status: 'ok', ids: [] });
  h.projections.mockReset().mockResolvedValue([]);
});
afterEach(() => vi.unstubAllEnvs());

describe('related strips on CIL', () => {
  it('related products come from the same category through CIL', async () => {
    h.cil.mockResolvedValueOnce(cards('a', 'self', 'b', 'c', 'd'));
    const out = await getRelatedProducts(product, ctx);
    expect(out.map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(h.cil).toHaveBeenCalledTimes(1);
    expect(h.cil.mock.calls[0]![0]).toMatchObject({ scope: 'category', categorySlug: 'original-pods', limit: 5, withFacets: false });
    expect(h.search).not.toHaveBeenCalled();
  });
  it('a short deepest read is topped up from the root category', async () => {
    h.cil.mockResolvedValueOnce(cards('a')).mockResolvedValueOnce(cards('a', 'b', 'c', 'd', 'e'));
    const out = await getRelatedProducts(product, ctx);
    expect(out.map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(h.cil.mock.calls[1]![0]).toMatchObject({ categorySlug: 'pods', limit: 8 });
  });
  it('the bestseller fill uses lib/ct, because CIL cannot filter on it', async () => {
    h.cil.mockResolvedValueOnce(cards('a')).mockResolvedValueOnce(cards('b')).mockRejectedValueOnce(new CilSkip('unsupported_filter'));
    await getRelatedProducts(product, ctx);
    expect(h.search).toHaveBeenCalled();
  });
  it('a CIL error falls back to lib/ct', async () => {
    h.cil.mockRejectedValue(new CilError('timeout'));
    await getRelatedProducts(product, ctx);
    expect(h.search).toHaveBeenCalled();
  });
  it('with catalog off CIL is never called', async () => {
    vi.stubEnv('CIL_DOMAINS', '');
    await getRelatedProducts(product, ctx);
    expect(h.cil).not.toHaveBeenCalled();
  });
  it('compatible capsules filter by the machine system through CIL', async () => {
    h.cil.mockResolvedValueOnce(cards('p1', 'p2'));
    const out = await getCompatibleCapsules({ shape: 'machine', systemKey: 'original' }, ctx);
    expect(out.map((p) => p.id)).toEqual(['p1', 'p2']);
    const call = h.cil.mock.calls[0]![0];
    expect(call).toMatchObject({ categorySlug: 'pods', limit: 4 });
    expect(call.params.facets).toEqual({ system: ['original'] });
  });
  it('a machine that takes no capsules makes no CIL call', async () => {
    expect(await getCompatibleCapsules({ shape: 'pods' as never, systemKey: 'original' }, ctx)).toEqual([]);
    expect(h.cil).not.toHaveBeenCalled();
  });
});
