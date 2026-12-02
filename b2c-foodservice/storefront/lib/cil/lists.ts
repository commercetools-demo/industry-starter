import 'server-only';
import { withCatalogToken } from '@/lib/cil/catalog-session';
import { mapCilProductSummary } from '@/lib/cil/catalog/product-summary';
import { CilSkip, userErrorToApp } from '@/lib/cil/errors';
import {
  CilAddSavedLineDocument, CilCreateSavedListDocument, CilRemoveSavedLineDocument,
  CilSavedCardDocument, CilSavedIdsDocument, CilSavedListsDocument,
} from '@/lib/cil/__generated__/graphql';
import { cilQuery } from '@/lib/cil/graphql';
import { getShopperToken } from '@/lib/cil/shopper';
import { mapCilSavedList, type CilSavedCard, type CilSavedLine } from '@/lib/cil/mappers/saved-list';
import { idByKey, rootCategoryName } from '@/lib/category-tree';
import { getCategoryTree } from '@/lib/ct/categories';
import { SKU_PATTERN } from '@/lib/ct/inventory';
import { ListFullError, MAX_LIST_LINES } from '@/lib/ct/shopping-lists';
import { AppError } from '@/lib/errors';
import type { CartMarket } from '@/lib/ct/cart';
import type { SavedList } from '@/lib/types';

const LIST_NAME = 'Saved items';
const CARD_CONCURRENCY = 8;

interface CilList { id: string; lines: CilSavedLine[] }

/** D1: no list is `null`, one list is used, more than one is a skip (lib/ct picks "the first", and the two must not disagree). */
async function readList(token: string): Promise<CilList | null> {
  const { shoppingLists } = await cilQuery(CilSavedListsDocument, {}, { token });
  if (shoppingLists.length === 0) return null;
  if (shoppingLists.length > 1) throw new CilSkip('unsupported_input');
  const l = shoppingLists[0]!;
  return { id: l.id, lines: l.lines.map((x) => ({ id: x.id, sku: x.sku, productName: x.productName, addedAt: String(x.addedAt) })) };
}

/** Runs fn over items, at most `limit` at a time, keeping the order of the results. */
async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!);
      }
    }),
  );
  return out;
}

function variantIdOf(refs: { sku: string; variantId: number }[], sku: string): number | null {
  return refs.find((r) => r.sku === sku)?.variantId ?? null;
}

/** The ids of one SKU's product, or null when the SKU has no product (deleted or unpublished). */
async function idsOfSku(market: CartMarket, sku: string): Promise<{ productId: string; variantId: number | null } | null> {
  const data = await withCatalogToken('all', market, (token) => cilQuery(CilSavedIdsDocument, { sku }, { token }));
  return data.product ? { productId: data.product.ctId, variantId: variantIdOf(data.product.variantRefs, sku) } : null;
}

async function cardsOf(lines: CilSavedLine[], market: CartMarket, withProducts: boolean): Promise<Map<string, CilSavedCard>> {
  const skus = [...new Set(lines.map((l) => l.sku))];
  const tree = withProducts ? await getCategoryTree(market.locale) : [];
  const ctx = { locale: market.locale, country: market.country, currency: market.currency, categoryName: (ids: string[]) => rootCategoryName(tree, ids), categoryIdByKey: idByKey(tree) };
  const found = await pool(skus, CARD_CONCURRENCY, async (sku): Promise<[string, CilSavedCard] | null> => {
    if (!withProducts) {
      const ids = await idsOfSku(market, sku);
      return ids ? [sku, { ...ids, product: null }] : null;
    }
    const data = await withCatalogToken('all', market, (token) => cilQuery(CilSavedCardDocument, { sku }, { token }));
    const p = data.product;
    if (!p) return null;
    return [sku, { productId: p.ctId, variantId: variantIdOf(p.variantRefs, sku), product: mapCilProductSummary(p, ctx) }];
  });
  const map = new Map<string, CilSavedCard>();
  for (const f of found) {
    if (f) map.set(f[0], f[1]);
    else console.info(JSON.stringify({ evt: 'cil_saved_orphan' }));
  }
  return map;
}

export interface LoadSavedOptions { withProducts: boolean; /** A chosen collection store needs per-store stock on the card, which CIL does not give. */ storeChosen?: boolean }

/** X4-04: the signed-in customer's saved list. `null` when there is no list. Throws CilSkip when lib/ct must answer. */
export async function loadSavedListViaCil(market: CartMarket, opts: LoadSavedOptions): Promise<SavedList | null> {
  if (opts.withProducts && opts.storeChosen) throw new CilSkip('unsupported_input');
  const token = await getShopperToken();
  const list = await readList(token);
  if (!list) return null;
  return mapCilSavedList(list.id, list.lines, await cardsOf(list.lines, market, opts.withProducts));
}

export interface SaveInput { productId: string; sku: string }

/** X4-05 / D3: save one product. Reads first, writes only when every check passes. */
export async function saveProductViaCil(market: CartMarket, input: SaveInput): Promise<SavedList | null> {
  if (!SKU_PATTERN.test(input.sku)) throw new AppError('validation_failed', 422);
  const token = await getShopperToken();
  const own = await idsOfSku(market, input.sku);
  if (!own || own.productId !== input.productId) throw new AppError('validation_failed', 422);

  let list = await readList(token);
  if (list) {
    const have = await cardsOf(list.lines, market, false);
    if ([...have.values()].some((c) => c.productId === input.productId)) return loadSavedListViaCil(market, { withProducts: false });
    if (list.lines.length >= MAX_LIST_LINES) throw new ListFullError();
  } else {
    const created = await cilQuery(CilCreateSavedListDocument, { input: { name: LIST_NAME } }, { token });
    const err = created.createShoppingList.userErrors[0];
    if (err || !created.createShoppingList.shoppingList) throw userErrorToApp(err?.code ?? 'INVALID_INPUT');
    list = { id: created.createShoppingList.shoppingList.id, lines: [] };
  }
  const added = await cilQuery(CilAddSavedLineDocument, { listId: list.id, sku: input.sku }, { token });
  const err = added.addToShoppingList.userErrors[0];
  if (err) throw userErrorToApp(err.code);
  return loadSavedListViaCil(market, { withProducts: false });
}

/** X4-05 / D4: remove every line of the product. A product that is not saved changes nothing. */
export async function removeProductViaCil(market: CartMarket, productId: string): Promise<SavedList | null> {
  const token = await getShopperToken();
  const list = await readList(token);
  if (!list) return null;
  const cards = await cardsOf(list.lines, market, false);
  for (const line of list.lines) {
    if (cards.get(line.sku)?.productId !== productId) continue;
    const r = await cilQuery(CilRemoveSavedLineDocument, { input: { listId: list.id, lineId: line.id } }, { token });
    const err = r.removeShoppingListLine.userErrors[0];
    if (err) throw userErrorToApp(err.code);
  }
  return loadSavedListViaCil(market, { withProducts: false });
}
