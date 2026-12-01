import type { ProductProjection } from '@commercetools/platform-sdk';
import { describe, expect, it } from 'vitest';
import { mapCilProductSummary } from '@/lib/cil/catalog/product-summary';
import { mapProductSummary } from '@/lib/mappers/product-summary';
import type { CilProductLike, CilVariantLike } from '@/lib/mappers/cil-projection';

const ctx = {
  locale: 'en-US', country: 'US', currency: 'USD',
  categoryName: (ids: string[]) => (ids.includes('cat-pods') ? 'Pods' : ids.includes('cat-machines') ? 'Machines' : ''),
  categoryIdByKey: { 'mcf-cat-pods': 'cat-pods', 'mcf-cat-machines': 'cat-machines' },
};
const L = (s: string) => ({ 'en-US': s });
const e = (key: string, label: string) => ({ key, label });
const usd = (cents: number) => ({ type: 'centPrecision', centAmount: cents, currencyCode: 'USD', fractionDigits: 2 });
const amount = (cents: number) => ({ amount: (cents / 100).toFixed(2), currencyCode: 'USD' });
const img = { url: 'https://img.example/a.png', w: 2000, h: 3000 };

interface Spec {
  id: string; slug: string; name: string; categoryKey: string; attrs: Record<string, unknown>;
  variants: { sku: string; attrs: Record<string, unknown>; pay?: number; was?: number; discountName?: string }[];
  rating?: { average: number; count: number };
}

/** The same product as the lib/ct path reads it and as CIL returns it. */
function both(s: Spec): { ct: ProductProjection; cil: CilProductLike } {
  const ctVariant = (v: Spec['variants'][number], id: number) => ({
    id, sku: v.sku,
    images: [{ url: img.url, dimensions: { w: img.w, h: img.h } }],
    attributes: Object.entries(v.attrs).map(([name, value]) => ({ name, value })),
    ...(v.pay === undefined ? {} : {
      price: v.was !== undefined
        ? { id: 'p', value: usd(v.was), discounted: { value: usd(v.pay), discount: { typeId: 'product-discount', id: 'd', obj: { name: L(v.discountName ?? '') } } } }
        : { id: 'p', value: usd(v.pay) },
    }),
  });
  const ct = {
    id: s.id, name: L(s.name), slug: L(s.slug), categories: [{ typeId: 'category', id: s.categoryKey.replace('mcf-cat-', 'cat-') }],
    attributes: Object.entries(s.attrs).map(([name, value]) => ({ name, value })),
    masterVariant: ctVariant(s.variants[0]!, 1), variants: s.variants.slice(1).map((v, i) => ctVariant(v, i + 2)),
    ...(s.rating ? { reviewRatingStatistics: { averageRating: s.rating.average, count: s.rating.count, ratingsDistribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: s.rating.count } } } : {}),
  } as unknown as ProductProjection;
  const cilVariant = (v: Spec['variants'][number]): CilVariantLike => ({
    sku: v.sku, images: [{ url: img.url, alt: null, width: img.w, height: img.h }], attributes: { raw: v.attrs },
    ...(v.pay === undefined ? {} : {
      price: amount(v.pay),
      ...(v.was !== undefined ? { priceBeforeDiscount: amount(v.was), discountedPrice: { value: amount(v.pay), productDiscount: { name: v.discountName } } } : {}),
    }),
  });
  const cil: CilProductLike = {
    ctId: s.id, slug: s.slug, productName: s.name, categories: [{ key: s.categoryKey }], attributes: { raw: s.attrs },
    ratingStats: s.rating ? { average: s.rating.average, count: s.rating.count, oneStar: 0, twoStars: 0, threeStars: 0, fourStars: 0, fiveStars: s.rating.count } : null,
    variants: s.variants.map(cilVariant),
  };
  return { ct, cil };
}

const SPECS: Record<string, Spec> = {
  pod: {
    id: 'p-pod', slug: 'lungo-sunrise', name: 'Lungo Sunrise', categoryKey: 'mcf-cat-pods',
    attrs: { badge: e('new', 'New'), intensity: 5, roast: e('light', 'Light'), system: e('original', 'Original'), subscribable: true, flavourNotes: [L('citrus')] },
    variants: [{ sku: 'MCF-POD-LUNGO-10', attrs: { capsulesPerPack: 10 }, pay: 995 }, { sku: 'MCF-POD-LUNGO-50', attrs: { capsulesPerPack: 50 }, pay: 4500 }],
    rating: { average: 4.66, count: 12 },
  },
  coffee: {
    id: 'p-coffee', slug: 'cold-brew-blend', name: 'Cold Brew Blend', categoryKey: 'mcf-cat-pods',
    attrs: { badge: e('limited-edition', 'Limited Edition'), roast: e('medium-dark', 'Medium Dark'), intensity: 6, subscribable: false, origin: 'Brazil, Peru' },
    variants: [{ sku: 'MCF-COF-COLDBREW-250-WB', attrs: { grind: e('whole-bean', 'Whole Bean'), sizeGrams: 250 }, pay: 1495 }, { sku: 'MCF-COF-COLDBREW-250-GR', attrs: { grind: e('ground', 'Ground'), sizeGrams: 250 }, pay: 1495 }],
  },
  machine: {
    id: 'p-machine', slug: 'pod-one', name: 'Pod One', categoryKey: 'mcf-cat-machines',
    attrs: { badge: e('bestseller', 'Bestseller'), system: e('original', 'Original'), subscribable: false },
    variants: [
      { sku: 'MCF-MAC-POD1-BLA-M', attrs: { colour: e('black', 'Black'), bundle: e('machine-only', 'Machine Only') }, pay: 10965, was: 12900, discountName: 'Seasonal machine sale' },
      { sku: 'MCF-MAC-POD1-RED-M', attrs: { colour: e('red', 'Red'), bundle: e('machine-only', 'Machine Only') }, pay: 10965, was: 12900, discountName: 'Seasonal machine sale' },
    ],
  },
  unpriced: {
    id: 'p-unpriced', slug: 'intenso-pods', name: 'Intenso', categoryKey: 'mcf-cat-pods',
    attrs: { badge: e('none', 'None'), subscribable: false }, variants: [{ sku: 'MCF-POD-INTENSO-10', attrs: { capsulesPerPack: 10 } }],
  },
};

describe('mapCilProductSummary', () => {
  for (const [shape, spec] of Object.entries(SPECS)) {
    it(`the CIL summary equals the lib/ct summary for ${shape}`, () => {
      const { ct, cil } = both(spec);
      expect(mapCilProductSummary(cil, ctx)).toEqual(mapProductSummary(ct, ctx));
    });
  }
  it('id is the commercetools id, never the node id', () => {
    const { cil } = both(SPECS.pod!);
    expect(mapCilProductSummary({ ...cil, ctId: 'ct-123' }, ctx).id).toBe('ct-123');
  });
  it('prices are integer minor units', () => {
    const s = mapCilProductSummary(both(SPECS.machine!).cil, ctx);
    expect(s.price?.from).toEqual({ centAmount: 10965, currencyCode: 'USD' });
    expect(s.price?.old).toEqual({ centAmount: 12900, currencyCode: 'USD' });
    expect(Number.isInteger(s.price?.from.centAmount)).toBe(true);
  });
  it('a product without a price in the market has price null', () => {
    expect(mapCilProductSummary(both(SPECS.unpriced!).cil, ctx).price).toBeNull();
  });
  it('a product without ratingStats has no rating', () => {
    expect(mapCilProductSummary(both(SPECS.coffee!).cil, ctx).rating).toBeNull();
  });
  it('the category name comes from the tree by category key', () => {
    expect(mapCilProductSummary(both(SPECS.machine!).cil, ctx).categoryName).toBe('Machines');
  });
});
