// @vitest-environment node
// X4-03 to X4-05: the mapper and the CIL saved-list functions. cilQuery is mocked by document name; lib/ct is not touched.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CilSkip } from '@/lib/cil/errors';
import { mapCilSavedList, type CilSavedCard } from '@/lib/cil/mappers/saved-list';

const h = vi.hoisted(() => ({ calls: [] as { op: string; vars: unknown }[], answers: {} as Record<string, (v: never) => unknown> }));
vi.mock('@/lib/cil/__generated__/graphql', () => {
  const doc = (name: string) => ({ kind: 'Document', definitions: [{ kind: 'OperationDefinition', name: { value: name } }] });
  return {
    CilSavedListsDocument: doc('CilSavedLists'), CilSavedCardDocument: doc('CilSavedCard'), CilSavedIdsDocument: doc('CilSavedIds'),
    CilCreateSavedListDocument: doc('CilCreateSavedList'), CilAddSavedLineDocument: doc('CilAddSavedLine'), CilRemoveSavedLineDocument: doc('CilRemoveSavedLine'),
  };
});
vi.mock('@/lib/cil/graphql', () => ({
  cilQuery: async (d: { definitions: { name: { value: string } }[] }, vars: never) => {
    const op = d.definitions[0]!.name.value;
    h.calls.push({ op, vars });
    return h.answers[op]!(vars);
  },
}));
vi.mock('@/lib/cil/shopper', () => ({ getShopperToken: async () => 'shopper-token' }));
vi.mock('@/lib/cil/catalog-session', () => ({ withCatalogToken: async (_s: string, _m: unknown, fn: (t: string) => unknown) => fn('catalog-token') }));
vi.mock('@/lib/ct/categories', () => ({ getCategoryTree: async () => [] }));
vi.mock('@/lib/ct/inventory', () => ({ SKU_PATTERN: /^[A-Za-z0-9._-]{1,64}$/ }));
vi.mock('@/lib/ct/shopping-lists', () => {
  class ListFullError extends Error {}
  return { ListFullError, MAX_LIST_LINES: 3 };
});
vi.mock('@/lib/cil/catalog/product-summary', () => ({ mapCilProductSummary: (n: { ctId: string }) => ({ id: n.ctId, name: 'card' }) }));

import { ListFullError } from '@/lib/ct/shopping-lists';
import { loadSavedListViaCil, removeProductViaCil, saveProductViaCil } from '@/lib/cil/lists';

const market = { locale: 'en-US', currency: 'USD', country: 'US' };
const P1 = '3f1c2a9e-7a1b-4c53-9d0e-1a2b3c4d5e61';
const P2 = '3f1c2a9e-7a1b-4c53-9d0e-1a2b3c4d5e62';
const line = (id: string, sku: string, addedAt: string) => ({ id, sku, productName: `name ${sku}`, addedAt });
const productOf = (sku: string) => ({ ctId: sku === 'S1' || sku === 'S1B' ? P1 : P2, variantRefs: [{ sku, variantId: sku === 'S1B' ? 2 : 1 }] });

function lists(...ls: { id: string; lines: ReturnType<typeof line>[] }[]) {
  h.answers.CilSavedLists = () => ({ shoppingLists: ls.map((l) => ({ ...l, name: 'Saved items', lineCount: l.lines.length })) });
}
beforeEach(() => {
  h.calls.length = 0;
  h.answers = {
    CilSavedIds: ({ sku }: { sku: string }) => ({ product: sku === 'GONE' ? null : productOf(sku) }),
    CilSavedCard: ({ sku }: { sku: string }) => ({ product: sku === 'GONE' ? null : { ...productOf(sku), variants: [] } }),
    CilCreateSavedList: () => ({ createShoppingList: { shoppingList: { id: 'new-list', name: 'Saved items', lineCount: 0 }, userErrors: [] } }),
    CilAddSavedLine: () => ({ addToShoppingList: { shoppingList: { id: 'l1', lineCount: 1 }, userErrors: [] } }),
    CilRemoveSavedLine: () => ({ removeShoppingListLine: { shoppingList: { id: 'l1', lineCount: 0 }, userErrors: [] } }),
  };
  vi.spyOn(console, 'info').mockImplementation(() => {});
});
const ops = () => h.calls.map((c) => c.op);

describe('mapCilSavedList', () => {
  const card = (productId: string, variantId: number | null = 1): CilSavedCard => ({ productId, variantId, product: null });
  it('items are newest first', () => {
    const cards = new Map([['A', card('pa')], ['B', card('pb')]]);
    const out = mapCilSavedList('l', [line('1', 'A', '2026-01-01T00:00:00Z'), line('2', 'B', '2026-02-01T00:00:00Z')], cards);
    expect(out.items.map((i) => i.productId)).toEqual(['pb', 'pa']);
  });
  it('productId is the commercetools id and variantId the integer variant id', () => {
    const out = mapCilSavedList('l', [line('1', 'A', '2026-01-01T00:00:00Z')], new Map([['A', card('pa', 3)]]));
    expect(out.items[0]).toMatchObject({ productId: 'pa', variantId: 3, lineItemId: '1', name: 'name A' });
  });
  it('a line without a product is skipped', () => {
    expect(mapCilSavedList('l', [line('1', 'GONE', '2026-01-01T00:00:00Z')], new Map()).items).toEqual([]);
  });
  it('two lines of one product keep the newest', () => {
    const cards = new Map([['A', card('pa')], ['A2', card('pa', 2)]]);
    const out = mapCilSavedList('l', [line('1', 'A', '2026-01-01T00:00:00Z'), line('2', 'A2', '2026-03-01T00:00:00Z')], cards);
    expect(out.items).toHaveLength(1);
    expect(out.items[0]!.lineItemId).toBe('2');
  });
  it('version is 0', () => {
    expect(mapCilSavedList('l', [], new Map()).version).toBe(0);
  });
});

describe('loadSavedListViaCil', () => {
  it('no list is null', async () => {
    lists();
    expect(await loadSavedListViaCil(market, { withProducts: true })).toBeNull();
  });
  it('two lists fall back to lib/ct', async () => {
    lists({ id: 'a', lines: [] }, { id: 'b', lines: [] });
    await expect(loadSavedListViaCil(market, { withProducts: true })).rejects.toBeInstanceOf(CilSkip);
  });
  it('view=ids makes no full card read', async () => {
    lists({ id: 'l1', lines: [line('1', 'S1', '2026-01-01T00:00:00Z')] });
    await loadSavedListViaCil(market, { withProducts: false });
    expect(ops()).not.toContain('CilSavedCard');
    expect(ops()).toContain('CilSavedIds');
  });
  it('a chosen collection store sends the full read to lib/ct', async () => {
    await expect(loadSavedListViaCil(market, { withProducts: true, storeChosen: true })).rejects.toBeInstanceOf(CilSkip);
    expect(h.calls).toHaveLength(0);
  });
  it('an orphan line is dropped', async () => {
    lists({ id: 'l1', lines: [line('1', 'GONE', '2026-01-01T00:00:00Z'), line('2', 'S2', '2026-01-02T00:00:00Z')] });
    const out = await loadSavedListViaCil(market, { withProducts: true });
    expect(out!.items.map((i) => i.productId)).toEqual([P2]);
  });
});

describe('saveProductViaCil', () => {
  it('save with sku adds through CIL', async () => {
    lists({ id: 'l1', lines: [] });
    await saveProductViaCil(market, { productId: P1, sku: 'S1' });
    expect(h.calls.find((c) => c.op === 'CilAddSavedLine')!.vars).toEqual({ listId: 'l1', sku: 'S1' });
  });
  it('save creates the list first when there is none', async () => {
    lists();
    await saveProductViaCil(market, { productId: P1, sku: 'S1' });
    expect(ops().indexOf('CilCreateSavedList')).toBeLessThan(ops().indexOf('CilAddSavedLine'));
    expect(h.calls.find((c) => c.op === 'CilAddSavedLine')!.vars).toMatchObject({ listId: 'new-list' });
  });
  it('save of a SKU of another product is 422 and writes nothing', async () => {
    lists({ id: 'l1', lines: [] });
    await expect(saveProductViaCil(market, { productId: P2, sku: 'S1' })).rejects.toMatchObject({ status: 422 });
    expect(ops()).not.toContain('CilAddSavedLine');
  });
  it('save of an unknown SKU is 422 and writes nothing', async () => {
    await expect(saveProductViaCil(market, { productId: P1, sku: 'GONE' })).rejects.toMatchObject({ status: 422 });
    expect(ops()).not.toContain('CilAddSavedLine');
  });
  it('save on a full list is list_full and writes nothing', async () => {
    lists({ id: 'l1', lines: [line('1', 'S2', 'a'), line('2', 'S2', 'b'), line('3', 'S2', 'c')] });
    await expect(saveProductViaCil(market, { productId: P1, sku: 'S1' })).rejects.toBeInstanceOf(ListFullError);
    expect(ops()).not.toContain('CilAddSavedLine');
  });
  it('a product that is already saved changes nothing (a second add would raise the quantity)', async () => {
    lists({ id: 'l1', lines: [line('1', 'S1B', '2026-01-01T00:00:00Z')] });
    await saveProductViaCil(market, { productId: P1, sku: 'S1' });
    expect(ops()).not.toContain('CilAddSavedLine');
  });
  it('a userError becomes the app error', async () => {
    lists({ id: 'l1', lines: [] });
    h.answers.CilAddSavedLine = () => ({ addToShoppingList: { shoppingList: null, userErrors: [{ code: 'UNKNOWN_SKU', message: 'x', field: 'sku' }] } });
    await expect(saveProductViaCil(market, { productId: P1, sku: 'S1' })).rejects.toMatchObject({ status: 404 });
  });
});

describe('removeProductViaCil', () => {
  it('remove deletes every line of the product', async () => {
    lists({ id: 'l1', lines: [line('1', 'S1', '2026-01-01T00:00:00Z'), line('2', 'S1B', '2026-01-02T00:00:00Z'), line('3', 'S2', '2026-01-03T00:00:00Z')] });
    await removeProductViaCil(market, P1);
    const removed = h.calls.filter((c) => c.op === 'CilRemoveSavedLine').map((c) => (c.vars as { input: { lineId: string } }).input.lineId);
    expect(removed.sort()).toEqual(['1', '2']);
  });
  it('a product that is not saved changes nothing', async () => {
    lists({ id: 'l1', lines: [line('3', 'S2', '2026-01-03T00:00:00Z')] });
    await removeProductViaCil(market, P1);
    expect(ops()).not.toContain('CilRemoveSavedLine');
  });
});
