// @vitest-environment node
// X6-02: the CIL store and stock reads give the same answers as the lib/ct path for the same data. cilQuery is mocked.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fromMalvaStockEntry } from '@/lib/cil/mappers/stock';
import { mapChannels } from '@/lib/mappers/channel';
import { rowsFromEntries, toInventoryDetail, toSkuAvailability } from '@/lib/mappers/inventory';

const h = vi.hoisted(() => ({ calls: [] as { op: string; vars: Record<string, unknown> }[], stores: [] as { id: string; json: string }[], stock: [] as unknown[] }));
vi.mock('@/lib/cil/__generated__/graphql', () => {
  const doc = (name: string) => ({ kind: 'Document', definitions: [{ kind: 'OperationDefinition', name: { value: name } }] });
  return { CilCollectionStoresDocument: doc('CilCollectionStores'), CilStoreStockDocument: doc('CilStoreStock') };
});
vi.mock('@/lib/cil/graphql', () => ({
  cilQuery: async (d: { definitions: { name: { value: string } }[] }, vars: Record<string, unknown>) => {
    const op = d.definitions[0]!.name.value;
    h.calls.push({ op, vars });
    if (op === 'CilCollectionStores') return { collectionStores: vars.country === 'US' ? h.stores : [] };
    return { storeStock: h.stock };
  },
}));
vi.mock('@/lib/cil/catalog-session', () => ({ withCatalogToken: async (_s: string, _m: unknown, fn: (t: string) => unknown) => fn('tok') }));
vi.mock('@/lib/ct/public-cache', () => ({ cachedPublic: (_k: string, _p: string[], fn: unknown) => fn }));
vi.mock('@/lib/ct/channels', () => ({ getBrandChannelIds: async () => ({ 'drinks-ch': 'malva-drinks' }) }));
vi.mock('@/lib/ct/inventory', () => ({ assertValidSku: (s: string) => s }));

import { getInventoryDetailViaCil, getStoreAvailabilityViaCil, getStoresForCountryViaCil } from '@/lib/cil/stores';

const channel = (n: number, city: string) => ({
  id: `ch${n}`, key: `mcf-store-${n}`, roles: ['InventorySupply'], name: { 'en-US': `Store ${n}` },
  address: { country: 'US', city, streetName: 'Main St', streetNumber: `${n}`, postalCode: '10001' },
  custom: { fields: { hours: '{"mon":{"open":"07:00","close":"18:00"}}', collectionMinutes: 12 } },
  geoLocation: { type: 'Point', coordinates: [-73.9, 40.7] },
});
const channels = [channel(2, 'Brooklyn'), channel(1, 'Astoria')];

beforeEach(() => {
  h.calls.length = 0;
  h.stores = channels.map((c) => ({ id: c.id, json: JSON.stringify(c) }));
  h.stock = [];
});

describe('stores through CIL', () => {
  it('the CIL store list equals the lib/ct store list for US', async () => {
    const viaCt = mapChannels(channels as never, 'en-US').filter((s) => s.country === 'US');
    expect(await getStoresForCountryViaCil('US', 'en-US')).toEqual(viaCt);
    expect(viaCt.map((s) => s.city)).toEqual(['Astoria', 'Brooklyn']);
  });
  it('Canada has no stores', async () => {
    expect(await getStoresForCountryViaCil('CA', 'en-CA')).toEqual([]);
  });
  it('a record that is not JSON is a CIL error (the read falls back)', async () => {
    h.stores = [{ id: 'x', json: '{nope' }];
    await expect(getStoresForCountryViaCil('US', 'en-US')).rejects.toMatchObject({ kind: 'graphql' });
  });
});

describe('stock through CIL', () => {
  const entries = [
    { sku: 'POD', supplyChannel: undefined, availableQuantity: 40, restockableInDays: 5 },
    { sku: 'POD', supplyChannel: { id: 'ch1' }, availableQuantity: 0 },
    { sku: 'POD', supplyChannel: { id: 'ch2' }, availableQuantity: 3 },
    { sku: 'DRINK', supplyChannel: { id: 'drinks-ch' }, availableQuantity: 12 },
  ];
  const malva = entries.map((e) => ({ sku: e.sku, channelId: e.supplyChannel?.id ?? null, availableQuantity: e.availableQuantity, restockableInDays: e.restockableInDays ?? null }));

  it.each(['POD', 'DRINK'])('the CIL availability equals the lib/ct availability for %s', async (sku) => {
    h.stock = malva.filter((m) => m.sku === sku);
    const stores = [{ id: 'ch1', key: 'mcf-store-1' }, { id: 'ch2', key: 'mcf-store-2' }];
    const viaCt = toSkuAvailability(sku, rowsFromEntries(entries.filter((e) => e.sku === sku) as never), stores);
    expect(await getStoreAvailabilityViaCil(sku, stores)).toEqual(viaCt);
  });
  it('the CIL stock detail equals the lib/ct detail for every recorded SKU', async () => {
    h.stock = malva;
    const viaCt = toInventoryDetail(rowsFromEntries(entries as never), { 'drinks-ch': 'malva-drinks' });
    expect(await getInventoryDetailViaCil(['POD', 'DRINK'])).toEqual(viaCt);
  });
  it('more than 50 SKUs go out in chunks of 50', async () => {
    await getInventoryDetailViaCil(Array.from({ length: 120 }, (_, i) => `S${i}`));
    expect(h.calls.filter((c) => c.op === 'CilStoreStock').map((c) => (c.vars.skus as string[]).length)).toEqual([50, 50, 20]);
  });
  it('an empty SKU list makes no call', async () => {
    expect(await getInventoryDetailViaCil([])).toEqual({});
    expect(h.calls).toHaveLength(0);
  });
  it('the online entry has channelId null', () => {
    expect(fromMalvaStockEntry({ sku: 'K', channelId: null, availableQuantity: 1 }).channelId).toBeNull();
  });
});
