// X2-04: a CIL product as a commercetools-projection-shaped object, so the existing mappers (mapProductSummary, later
// mapProductDetail) run unchanged and listing parity is structural. Pure. Lives in lib/mappers because it names SDK types.
import type { Attribute, Price, ProductProjection, ProductVariant } from '@commercetools/platform-sdk';
import { toMinorUnits } from '@/lib/cil/money';

interface CilMoney { amount: string; currencyCode: string }

/** The fields of a CIL product (fragment CilListingProduct) that the projection needs. */
export interface CilProductLike {
  ctId: string;
  slug: string;
  productName: string;
  categories: { key?: string | null }[];
  attributes?: { raw?: unknown } | null;
  ratingStats?: { average: number; count: number; oneStar: number; twoStars: number; threeStars: number; fourStars: number; fiveStars: number } | null;
  variants: CilVariantLike[];
}

export interface CilVariantLike {
  sku: string;
  price?: CilMoney | null;
  priceBeforeDiscount?: CilMoney | null;
  discountedPrice?: { value: CilMoney; productDiscount?: { name?: string | null } | null } | null;
  images: { url: string; alt?: string | null; width?: number | null; height?: number | null }[];
  attributes?: { raw?: unknown } | null;
  priceTiers?: { minimumQuantity: number; price: CilMoney }[] | null;
}

const typedMoney = (m: CilMoney) => ({
  type: 'centPrecision' as const,
  centAmount: toMinorUnits(m.amount, m.currencyCode),
  currencyCode: m.currencyCode,
  fractionDigits: 2,
});

/** `raw` is a JSON map keyed by attribute name, in the same value shapes commercetools uses ({key,label} enums, locale maps, references). */
export function rawToAttributes(raw: unknown): Attribute[] {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return [];
  return Object.entries(raw as Record<string, unknown>).map(([name, value]) => ({ name, value }));
}

/**
 * CIL `price` is what the shopper pays; `priceBeforeDiscount` is the original (measured in X2-00, e14b). commercetools reads the
 * original as `value` and the payable amount as `discounted.value`.
 */
function cilPrice(v: CilVariantLike, locale: string): Price | undefined {
  if (!v.price) return undefined;
  const tiers = (v.priceTiers ?? []).map((t) => ({ minimumQuantity: t.minimumQuantity, value: typedMoney(t.price) }));
  const base = {
    id: '',
    value: typedMoney(v.priceBeforeDiscount && v.discountedPrice ? v.priceBeforeDiscount : v.price),
    ...(tiers.length ? { tiers } : {}),
  };
  if (!v.discountedPrice) return base as unknown as Price;
  const name = v.discountedPrice.productDiscount?.name;
  return {
    ...base,
    discounted: {
      value: typedMoney(v.discountedPrice.value),
      discount: { typeId: 'product-discount', id: '', ...(name ? { obj: { name: { [locale]: name } } } : {}) },
    },
  } as unknown as Price;
}

function cilVariant(v: CilVariantLike, id: number, locale: string): ProductVariant {
  const price = cilPrice(v, locale);
  return {
    id,
    sku: v.sku,
    images: v.images.map((i) => ({ url: i.url, dimensions: { w: i.width ?? 0, h: i.height ?? 0 }, ...(i.alt ? { label: i.alt } : {}) })),
    attributes: rawToAttributes(v.attributes?.raw),
    ...(price ? { price } : {}),
  } as unknown as ProductVariant;
}

/**
 * `categoryIdByKey` maps a category key to the commercetools category id (from the category tree), because CIL category ids are
 * not commercetools ids. Variant ids are positions (1 for the master); the real ids come from `variantRefs` when X3 is live.
 */
export function cilProductToProjection(p: CilProductLike, locale: string, categoryIdByKey: Record<string, string>): ProductProjection {
  const [master, ...rest] = p.variants;
  if (!master) throw new Error('cil_product_without_variants');
  const stats = p.ratingStats;
  return {
    id: p.ctId,
    name: { [locale]: p.productName },
    slug: { [locale]: p.slug },
    categories: p.categories.flatMap((c) => {
      const id = c.key ? categoryIdByKey[c.key] : undefined;
      return id ? [{ typeId: 'category' as const, id }] : [];
    }),
    attributes: rawToAttributes(p.attributes?.raw),
    masterVariant: cilVariant(master, 1, locale),
    variants: rest.map((v, i) => cilVariant(v, i + 2, locale)),
    ...(stats
      ? {
          reviewRatingStatistics: {
            averageRating: stats.average,
            count: stats.count,
            ratingsDistribution: { 1: stats.oneStar, 2: stats.twoStars, 3: stats.threeStars, 4: stats.fourStars, 5: stats.fiveStars },
          },
        }
      : {}),
  } as unknown as ProductProjection;
}

/** The fields of a CIL product (document CilProductBySku) that the product page needs. */
export interface CilDetailProductLike extends Omit<CilProductLike, 'attributes'> {
  description?: string | null;
  attributes?: { productTypeKey?: string | null; raw?: unknown } | null;
  variantRefs: { sku: string; variantId: number }[];
  recurringPrices: { sku: string; policyId: string; value: { centAmount: number; currencyCode: string } }[];
}

/**
 * X2-08: a CIL product as the projection `getProductBySku` reads, so `mapProductDetail` runs unchanged. Variant ids are the real
 * commercetools ids (`variantRefs`); the master (id 1) goes first. A variant without a ref is left out: the caller checks that
 * every SKU has one before it trusts this result.
 */
export function cilProductToDetailProjection(p: CilDetailProductLike, locale: string, categoryIdByKey: Record<string, string>): ProductProjection {
  const idBySku = new Map(p.variantRefs.map((r) => [r.sku, r.variantId]));
  const ordered = p.variants
    .filter((v) => idBySku.has(v.sku))
    .sort((a, b) => idBySku.get(a.sku)! - idBySku.get(b.sku)!);
  const base = cilProductToProjection({ ...p, variants: ordered }, locale, categoryIdByKey) as unknown as {
    masterVariant: Record<string, unknown>; variants: Record<string, unknown>[];
  } & Record<string, unknown>;
  const withIdAndRecurring = (v: Record<string, unknown>, sku: string) => ({
    ...v,
    id: idBySku.get(sku),
    recurrencePrices: p.recurringPrices
      .filter((r) => r.sku === sku)
      .map((r) => ({ recurrencePolicy: { typeId: 'recurrence-policy', id: r.policyId }, value: { type: 'centPrecision', centAmount: r.value.centAmount, currencyCode: r.value.currencyCode, fractionDigits: 2 } })),
  });
  const [master, ...rest] = ordered;
  return {
    ...base,
    ...(p.description ? { description: { [locale]: p.description } } : {}),
    productType: { typeId: 'product-type', id: '', obj: { key: p.attributes?.productTypeKey ?? undefined } },
    masterVariant: withIdAndRecurring(base.masterVariant, master!.sku),
    variants: base.variants.map((v, i) => withIdAndRecurring(v, rest[i]!.sku)),
  } as unknown as ProductProjection;
}
