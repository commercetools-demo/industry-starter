// @vitest-environment node
// X2-08: the CIL product page equals the lib/ct product page, per shape. Both sides run the real mapProductDetail; only the projection differs.
import type { ProductProjection } from '@commercetools/platform-sdk';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CilSkip } from '@/lib/cil/errors';
import { mapProductDetail } from '@/lib/mappers/product-detail';
import { cilProductToDetailProjection, type CilDetailProductLike } from '@/lib/mappers/cil-projection';
import type { Category } from '@/lib/types';

const h = vi.hoisted(() => ({ cil: vi.fn() }));
vi.mock('@/lib/cil/catalog-session', () => ({ withCatalogToken: (_s: string, _m: unknown, fn: (t: string) => unknown) => fn('tok') }));
vi.mock('@/lib/cil/graphql', () => ({ cilQuery: h.cil }));
vi.mock('@/lib/ct/inventory', () => ({ SKU_PATTERN: /^[A-Za-z0-9._-]{1,64}$/ }));

import { CIL_PDP_SHAPES, getProductProjectionViaCil } from '@/lib/cil/catalog/product';

const ctx = { locale: 'en-US', country: 'US', currency: 'USD' };
const tree: Category[] = [
  { id: 'cat-pods', key: 'mcf-cat-pods', name: 'Pods', slug: 'pods', children: [] },
  { id: 'cat-machines', key: 'mcf-cat-machines', name: 'Machines', slug: 'machines', children: [] },
];
const idByKey = { 'mcf-cat-pods': 'cat-pods', 'mcf-cat-machines': 'cat-machines' };
const L = (s: string) => ({ 'en-US': s });
const e = (key: string, label: string) => ({ key, label });
const usd = (cents: number) => ({ type: 'centPrecision', centAmount: cents, currencyCode: 'USD', fractionDigits: 2 });
const amount = (cents: number) => ({ amount: (cents / 100).toFixed(2), currencyCode: 'USD' });
const img = { url: 'https://img.example/a.png', w: 2000, h: 3000 };

interface V { sku: string; id: number; attrs: Record<string, unknown>; pay?: number; was?: number; discountName?: string; tiers?: [number, number][]; recurring?: [string, number][] }
interface Spec { id: string; slug: string; name: string; description?: string; typeKey: string; categoryKey: string; attrs: Record<string, unknown>; variants: V[]; rating?: { average: number; count: number } }

function both(s: Spec): { ct: ProductProjection; cil: CilDetailProductLike } {
  const ctVariant = (v: V) => ({
    id: v.id, sku: v.sku,
    images: [{ url: img.url, dimensions: { w: img.w, h: img.h } }],
    attributes: Object.entries(v.attrs).map(([name, value]) => ({ name, value })),
    recurrencePrices: (v.recurring ?? []).map(([id, c]) => ({ recurrencePolicy: { typeId: 'recurrence-policy', id }, value: usd(c) })),
    ...(v.pay === undefined ? {} : {
      price: {
        id: 'p',
        value: usd(v.was ?? v.pay),
        ...(v.was !== undefined ? { discounted: { value: usd(v.pay), discount: { typeId: 'product-discount', id: 'd', obj: { name: L(v.discountName ?? '') } } } } : {}),
        ...(v.tiers ? { tiers: v.tiers.map(([q, c]) => ({ minimumQuantity: q, value: usd(c) })) } : {}),
      },
    }),
  });
  const ct = {
    id: s.id, name: L(s.name), slug: L(s.slug), ...(s.description ? { description: L(s.description) } : {}),
    productType: { typeId: 'product-type', id: 'pt', obj: { key: s.typeKey } },
    categories: [{ typeId: 'category', id: idByKey[s.categoryKey as keyof typeof idByKey] }],
    attributes: Object.entries(s.attrs).map(([name, value]) => ({ name, value })),
    masterVariant: ctVariant(s.variants[0]!), variants: s.variants.slice(1).map(ctVariant),
    ...(s.rating ? { reviewRatingStatistics: { averageRating: s.rating.average, count: s.rating.count, ratingsDistribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: s.rating.count } } } : {}),
  } as unknown as ProductProjection;
  const cil: CilDetailProductLike = {
    ctId: s.id, slug: s.slug, productName: s.name, description: s.description ?? null, categories: [{ key: s.categoryKey }],
    attributes: { productTypeKey: s.typeKey, raw: s.attrs },
    ratingStats: s.rating ? { average: s.rating.average, count: s.rating.count, oneStar: 0, twoStars: 0, threeStars: 0, fourStars: 0, fiveStars: s.rating.count } : null,
    // CIL lists the default variant first, which need not be the master.
    variants: [...s.variants].reverse().map((v) => ({
      sku: v.sku, images: [{ url: img.url, alt: null, width: img.w, height: img.h }], attributes: { raw: v.attrs },
      priceTiers: (v.tiers ?? []).map(([q, c]) => ({ minimumQuantity: q, price: amount(c) })),
      ...(v.pay === undefined ? {} : {
        price: amount(v.pay),
        ...(v.was !== undefined ? { priceBeforeDiscount: amount(v.was), discountedPrice: { value: amount(v.pay), productDiscount: { name: v.discountName } } } : {}),
      }),
    })),
    variantRefs: s.variants.map((v) => ({ sku: v.sku, variantId: v.id })),
    recurringPrices: s.variants.flatMap((v) => (v.recurring ?? []).map(([policyId, c]) => ({ sku: v.sku, policyId, value: { centAmount: c, currencyCode: 'USD' } }))),
  };
  return { ct, cil };
}

const SPECS: Record<string, Spec> = {
  pods: {
    id: 'p-pod', slug: 'lungo-sunrise', name: 'Lungo Sunrise', description: 'Bright and citrusy. Great iced.', typeKey: 'mcf-pods', categoryKey: 'mcf-cat-pods',
    attrs: { badge: e('new', 'New'), intensity: 5, roast: e('light', 'Light'), system: e('original', 'Original'), subscribable: true, flavourNotes: [L('citrus')], origin: 'Brazil' },
    variants: [
      { sku: 'MCF-POD-LUNGO-10', id: 1, attrs: { capsulesPerPack: 10 }, pay: 995, recurring: [['pol-4w', 895]] },
      { sku: 'MCF-POD-LUNGO-50', id: 2, attrs: { capsulesPerPack: 50 }, pay: 4500, tiers: [[3, 4200]], recurring: [['pol-4w', 4000]] },
    ],
    rating: { average: 4.66, count: 12 },
  },
  coffee: {
    id: 'p-coffee', slug: 'cold-brew-blend', name: 'Cold Brew Blend', typeKey: 'mcf-coffee', categoryKey: 'mcf-cat-pods',
    attrs: { badge: e('limited-edition', 'Limited Edition'), roast: e('medium-dark', 'Medium Dark'), intensity: 6, subscribable: false, origin: 'Brazil, Peru' },
    variants: [
      { sku: 'MCF-COF-COLDBREW-250-WB', id: 1, attrs: { grind: e('whole-bean', 'Whole Bean'), sizeGrams: 250 }, pay: 1495 },
      { sku: 'MCF-COF-COLDBREW-250-GR', id: 2, attrs: { grind: e('ground', 'Ground'), sizeGrams: 250 }, pay: 1495 },
    ],
  },
  machine: {
    id: 'p-machine', slug: 'pod-one', name: 'Pod One', typeKey: 'mcf-machine', categoryKey: 'mcf-cat-machines',
    attrs: { badge: e('bestseller', 'Bestseller'), system: e('original', 'Original'), subscribable: false },
    variants: [
      { sku: 'MCF-MAC-POD1-BLA-M', id: 1, attrs: { colour: e('black', 'Black'), bundle: e('machine-only', 'Machine Only') }, pay: 10965, was: 12900, discountName: 'Seasonal machine sale' },
      { sku: 'MCF-MAC-POD1-RED-M', id: 2, attrs: { colour: e('red', 'Red'), bundle: e('machine-only', 'Machine Only') } },
    ],
  },
};

const detailCtx = {
  ...ctx, labels: { roast: { light: 'Light' } }, tree,
  inventory: { 'MCF-POD-LUNGO-10': { online: 5, stores: {} } }, policyIds: new Set(['pol-4w']),
};

describe('the CIL product page equals the lib/ct product page', () => {
  for (const [shape, spec] of Object.entries(SPECS)) {
    it(`the CIL product page equals the lib/ct product page for ${shape}`, () => {
      const { ct, cil } = both(spec);
      const viaCil = cilProductToDetailProjection(cil, ctx.locale, idByKey);
      expect(mapProductDetail(viaCil, detailCtx)).toEqual(mapProductDetail(ct, detailCtx));
    });
  }
  it('variant ids are the commercetools ids and the master comes first', () => {
    const { cil } = both(SPECS.pods!);
    const p = cilProductToDetailProjection(cil, ctx.locale, idByKey);
    expect([p.masterVariant.id, ...p.variants.map((v) => v.id)]).toEqual([1, 2]);
    expect(p.masterVariant.sku).toBe('MCF-POD-LUNGO-10');
  });
  it('recurring prices come from Product.recurringPrices', () => {
    const { cil } = both(SPECS.pods!);
    const p = cilProductToDetailProjection(cil, ctx.locale, idByKey);
    expect(p.masterVariant.recurrencePrices?.[0]).toMatchObject({ recurrencePolicy: { id: 'pol-4w' }, value: { centAmount: 895 } });
  });
});

describe('getProductProjectionViaCil', () => {
  beforeEach(() => h.cil.mockReset());
  it('another brand\'s SKU is not found', async () => {
    h.cil.mockResolvedValue({ product: null });
    expect(await getProductProjectionViaCil('MCF-MOD-X-1', ctx, 'malva-coffee', idByKey)).toBeNull();
  });
  it('an invalid code is not found before any CIL call', async () => {
    expect(await getProductProjectionViaCil('not a sku!', ctx, 'malva-coffee', idByKey)).toBeNull();
    expect(h.cil).not.toHaveBeenCalled();
  });
  it('a preset bundle always uses lib/ct', async () => {
    const { cil } = both({ ...SPECS.pods!, typeKey: 'malva-coffee-machine-bundle' });
    h.cil.mockResolvedValue({ product: cil });
    await expect(getProductProjectionViaCil('MCF-POD-LUNGO-10', ctx, 'malva-coffee', idByKey)).rejects.toEqual(new CilSkip('unsupported_product'));
  });
  it('an unknown product type uses lib/ct', async () => {
    const { cil } = both(SPECS.pods!);
    h.cil.mockResolvedValue({ product: { ...cil, attributes: { productTypeKey: 'mcf-new-thing', raw: {} } } });
    await expect(getProductProjectionViaCil('MCF-POD-LUNGO-10', ctx, 'malva-coffee', idByKey)).rejects.toBeInstanceOf(CilSkip);
  });
  it('without variantRefs (extension not live) it uses lib/ct', async () => {
    const { cil } = both(SPECS.pods!);
    h.cil.mockResolvedValue({ product: { ...cil, variantRefs: [] } });
    await expect(getProductProjectionViaCil('MCF-POD-LUNGO-10', ctx, 'malva-coffee', idByKey)).rejects.toBeInstanceOf(CilSkip);
  });
  it('a served shape returns the projection', async () => {
    const { cil } = both(SPECS.coffee!);
    h.cil.mockResolvedValue({ product: cil });
    const p = await getProductProjectionViaCil('MCF-COF-COLDBREW-250-WB', ctx, 'malva-coffee', idByKey);
    expect(p?.id).toBe('p-coffee');
  });
  it('the allowlist never holds the bundle or ready drink shapes', () => {
    expect(CIL_PDP_SHAPES.has('presetBundle')).toBe(false);
    expect(CIL_PDP_SHAPES.has('readyDrink')).toBe(false);
  });
});
