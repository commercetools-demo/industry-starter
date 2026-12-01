// X2-04: a CIL search node to the listing card. Pure. It builds a projection-shaped object and runs the SAME mapper as the
// lib/ct path (mapProductSummary), so the card cannot drift from today's.
import { mapProductSummary, type SummaryContext } from '@/lib/mappers/product-summary';
import { cilProductToProjection, type CilProductLike } from '@/lib/mappers/cil-projection';
import type { ProductSummary } from '@/lib/types';

export interface CilSummaryContext extends SummaryContext {
  /** Category key to commercetools category id, from the category tree (`idByKey(tree)`). */
  categoryIdByKey: Record<string, string>;
}

export function mapCilProductSummary(node: CilProductLike, ctx: CilSummaryContext): ProductSummary {
  return mapProductSummary(cilProductToProjection(node, ctx.locale, ctx.categoryIdByKey), ctx);
}
