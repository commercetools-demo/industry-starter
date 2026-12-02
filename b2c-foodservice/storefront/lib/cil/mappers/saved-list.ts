// X4-03: CIL shopping list lines plus their catalog cards to the app's SavedList. Pure.
import type { ProductSummary, SavedItem, SavedList } from '@/lib/types';

export interface CilSavedLine { id: string; sku: string; productName: string; addedAt: string }

/** What the catalog says about one line's SKU: the commercetools product id and the integer variant id. */
export interface CilSavedCard { productId: string; variantId: number | null; product: ProductSummary | null }

/**
 * Newest first (sorted here, Q-X-13), one item per product (the newest line wins). A line whose SKU has no product
 * (deleted or unpublished) has no product id to return and is dropped. `version` is 0: CIL has no list version and the
 * client uses it only for its optimistic copy.
 */
export function mapCilSavedList(listId: string, lines: CilSavedLine[], cards: Map<string, CilSavedCard>): SavedList {
  const newestFirst = [...lines].sort((a, b) => (a.addedAt < b.addedAt ? 1 : a.addedAt > b.addedAt ? -1 : 0));
  const seen = new Set<string>();
  const items: SavedItem[] = [];
  for (const line of newestFirst) {
    const card = cards.get(line.sku);
    if (!card || seen.has(card.productId)) continue;
    seen.add(card.productId);
    items.push({
      productId: card.productId,
      variantId: card.variantId,
      lineItemId: line.id,
      addedAt: line.addedAt,
      name: line.productName,
      product: card.product,
    });
  }
  return { id: listId, version: 0, items };
}
