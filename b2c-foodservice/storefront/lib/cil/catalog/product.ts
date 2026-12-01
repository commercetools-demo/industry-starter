import 'server-only';
import type { BrandSlug } from '@/lib/brands';
import { withCatalogToken } from '@/lib/cil/catalog-session';
import { CilSkip } from '@/lib/cil/errors';
import { CilProductBySkuDocument } from '@/lib/cil/__generated__/graphql';
import { cilQuery } from '@/lib/cil/graphql';
import { SKU_PATTERN } from '@/lib/ct/inventory';
import { cilProductToDetailProjection } from '@/lib/mappers/cil-projection';
import { shapeOf } from '@/lib/product/variant-config';
import type { ProductShape } from '@/lib/types';

type ProductProjection = ReturnType<typeof cilProductToDetailProjection>;

/**
 * Shapes the CIL product page serves (D5). A shape is added only in the commit whose parity test for it is green
 * (`lib/cil/catalog/product.test.ts`). `presetBundle` is never added: `getBundleView` needs a commercetools projection.
 * `readyDrink` is not added: its modifiers read the projection too.
 */
export const CIL_PDP_SHAPES: ReadonlySet<ProductShape> = new Set<ProductShape>(['pods', 'coffee', 'machine']);

/**
 * X2-08: the product of a SKU as the projection the product page maps. `null` means the SKU does not exist for this brand's
 * Store (an unknown SKU and another brand's SKU look the same, which replaces `isInBrandSelection`). Throws CilSkip when the
 * product is outside what CIL serves today, so the caller reads it from commercetools.
 */
export async function getProductProjectionViaCil(
  sku: string,
  ctx: { locale: string; country: string; currency: string },
  brand: BrandSlug,
  categoryIdByKey: Record<string, string>,
): Promise<ProductProjection | null> {
  if (!SKU_PATTERN.test(sku)) return null;
  const data = await withCatalogToken(brand, ctx, (token) =>
    cilQuery(CilProductBySkuDocument, { sku, currency: ctx.currency, country: ctx.country }, { token }),
  );
  const p = data.product;
  if (!p) return null;
  if (!CIL_PDP_SHAPES.has(shapeOf(p.attributes?.productTypeKey))) throw new CilSkip('unsupported_product');
  // Real variant ids come from the extension; without one for every variant the page cannot add to the bag, so commercetools serves it.
  const refs = new Set(p.variantRefs.map((r) => r.sku));
  if (p.variants.length === 0 || p.variants.some((v) => !refs.has(v.sku))) throw new CilSkip('unsupported_product');
  return cilProductToDetailProjection(p, ctx.locale, categoryIdByKey);
}
