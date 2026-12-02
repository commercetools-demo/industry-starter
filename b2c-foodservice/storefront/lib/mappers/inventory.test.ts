import { describe, expect, it } from 'vitest';
import { rowsFromEntries, toInventoryDetail, toSkuAvailability, type StockRow } from '@/lib/mappers/inventory';
import { LOW_STOCK_THRESHOLD } from '@/lib/shop-config';

const stores = [{ id: 's1', key: 'mcf-store-a' }, { id: 's2', key: 'mcf-store-b' }];
const row = (channelId: string | null, availableQuantity: number, extra: Partial<StockRow> = {}): StockRow => ({ sku: 'K', channelId, availableQuantity, ...extra });

describe('toSkuAvailability', () => {
  it('a store with zero stock is unavailable', () => {
    const a = toSkuAvailability('K', [row(null, 10), row('s1', 0)], stores);
    expect(a.stores[0]).toEqual({ storeKey: 'mcf-store-a', quantity: 0, state: 'out' });
  });
  it('a store at or below the low threshold is low', () => {
    const a = toSkuAvailability('K', [row(null, 10), row('s1', LOW_STOCK_THRESHOLD)], stores);
    expect(a.stores[0]!.state).toBe('low');
  });
  it('a store with no entry has quantity 0', () => {
    expect(toSkuAvailability('K', [row(null, 10)], stores).stores.map((s) => s.quantity)).toEqual([0, 0]);
  });
  it('the online entry decides ship', () => {
    expect(toSkuAvailability('K', [row(null, 0), row('s1', 99)], stores).ship).toBe('out');
  });
  it('a SKU stocked only in a brand warehouse ships from that entry', () => {
    expect(toSkuAvailability('K', [row('brand-ch', 50)], stores).ship).toBe('in');
  });
});

describe('toInventoryDetail', () => {
  it('splits online stock, store stock and restock fields', () => {
    const d = toInventoryDetail([row(null, 5, { restockableInDays: 3, minCartQuantity: 1, maxCartQuantity: 9 }), row('s1', 2)], {});
    expect(d.K).toEqual({ online: 5, stores: { s1: 2 }, restockableInDays: 3, minQty: 1, maxQty: 9 });
  });
  it('a brand channel counts as online stock', () => {
    expect(toInventoryDetail([row('brand-ch', 7)], { 'brand-ch': 'malva-drinks' }).K).toEqual({ online: 7, stores: {} });
  });
});

describe('rowsFromEntries', () => {
  it('an entry without a supply channel is the online row', () => {
    const [r] = rowsFromEntries([{ sku: 'K', availableQuantity: 4 } as never]);
    expect(r).toEqual({ sku: 'K', channelId: null, availableQuantity: 4 });
  });
});
