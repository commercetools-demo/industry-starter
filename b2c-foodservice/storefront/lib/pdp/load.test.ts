// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  product: vi.fn(), inventory: vi.fn(), policies: vi.fn(), cacheCalls: 0, inBrand: vi.fn(), bundle: vi.fn(), modifiers: vi.fn(), addIns: vi.fn(), choiceStock: vi.fn(),
}));
// A memoising stand-in for React's request-scoped cache(): one result per argument list.
vi.mock('react', () => ({
  cache: <A extends unknown[], R>(fn: (...a: A) => R) => {
    const memo = new Map<string, R>();
    return (...a: A): R => {
      const k = JSON.stringify(a);
      if (!memo.has(k)) memo.set(k, fn(...a));
      return memo.get(k) as R;
    };
  },
}));
vi.mock('@/lib/ct/product-detail', () => ({ getProductBySku: h.product, getRecurrencePolicies: h.policies }));
vi.mock('@/lib/ct/inventory', () => ({ getInventoryDetail: h.inventory }));
vi.mock('@/lib/ct/preset-bundles', () => ({ getBundleView: h.bundle }));
vi.mock('@/lib/ct/drink-modifiers', () => ({ getModifierOptions: h.modifiers, getAddInOptions: h.addIns, getChoiceStock: h.choiceStock }));
vi.mock('@/lib/ct/product-selections', () => ({ isInBrandSelection: h.inBrand }));
vi.mock('@/lib/ct/attribute-labels', () => ({ getAttributeLabels: async () => ({}) }));
vi.mock('@/lib/ct/categories', () => ({ getCategoryTree: async () => [] }));
vi.mock('@/lib/ct/shipping', () => ({ getFreeShippingThreshold: async () => ({ centAmount: 7500, currencyCode: 'USD' }) }));

import { loadProductPage } from '@/lib/pdp/load';

const projection = (subscribable = true, type = 'mcf-pods') => ({
  id: 'p1', productType: { obj: { key: type } }, name: { 'en-US': 'Ember' }, slug: { 'en-US': 'ember' }, categories: [],
  attributes: [{ name: 'subscribable', value: subscribable }],
  masterVariant: { id: 1, sku: 'A', attributes: [], images: [], price: { id: 'x', value: { currencyCode: 'USD', centAmount: 500 } } },
  variants: [],
});

beforeEach(() => {
  for (const f of [h.product, h.inventory, h.policies, h.inBrand, h.choiceStock, h.addIns]) f.mockReset();
  h.addIns.mockResolvedValue([]);
  h.choiceStock.mockImplementation(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, 5])));
  h.inBrand.mockResolvedValue(true);
  h.inventory.mockResolvedValue({ A: { online: 3, stores: {} } });
  h.policies.mockResolvedValue([{ id: 'r1', key: 'k', name: 'Every month', schedule: { unit: 'Months', value: 1 } }]);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('loadProductPage', () => {
  it('a product that is not in the brand selection does not exist on that brand', async () => {
    h.product.mockResolvedValue(projection());
    h.inBrand.mockResolvedValue(false);
    expect(await loadProductPage('X1', 'en-US', 'malva-drinks')).toBeNull();
    expect(h.inBrand).toHaveBeenCalledWith('p1', 'malva-drinks');
  });

  it('the brand defaults to Malva Coffee', async () => {
    h.product.mockResolvedValue(projection());
    expect(await loadProductPage('X2', 'en-US')).not.toBeNull();
    expect(h.inBrand).toHaveBeenCalledWith('p1', 'malva-coffee');
  });

  it('metadata and page share one cached load', async () => {
    h.product.mockResolvedValue(projection());
    const [a, b] = await Promise.all([loadProductPage('A', 'en-US'), loadProductPage('A', 'en-US')]);
    expect(a).toBe(b);
    expect(h.product).toHaveBeenCalledTimes(1);
    expect(h.product.mock.calls[0]?.[1]).toEqual({ locale: 'en-US', country: 'US', currency: 'USD' });
  });

  it('metadata uses the same market context as the page', async () => {
    h.product.mockResolvedValue(projection());
    const data = await loadProductPage('A-CA', 'en-CA');
    expect(h.product.mock.calls[0]?.[1]).toEqual({ locale: 'en-CA', country: 'CA', currency: 'CAD' });
    expect(data?.collection).toBe(false);
    expect(data?.currency).toBe('CAD');
  });

  it('unknown product returns null', async () => {
    h.product.mockResolvedValue(null);
    expect(await loadProductPage('NOPE', 'en-US')).toBeNull();
  });

  it('inventory failure still renders and is flagged, never claiming stock', async () => {
    h.product.mockResolvedValue(projection());
    h.inventory.mockRejectedValue(new Error('down'));
    const data = await loadProductPage('A-INV', 'en-US');
    expect(data?.inventoryFailed).toBe(true);
    expect(data?.product.variants[0]?.stock).toEqual({ online: 0, stores: {} });
  });

  it('policy failure hides the subscribe policies; machines get none', async () => {
    h.product.mockResolvedValue(projection());
    h.policies.mockRejectedValue(new Error('down'));
    expect((await loadProductPage('A-POL', 'en-US'))?.policies).toEqual([]);
    h.policies.mockResolvedValue([{ id: 'r1', key: 'k', name: 'n', schedule: { unit: 'Months', value: 1 } }]);
    h.product.mockResolvedValue(projection(true, 'mcf-machine'));
    expect((await loadProductPage('M', 'en-US'))?.policies).toEqual([]);
    h.product.mockResolvedValue(projection(true));
    expect((await loadProductPage('B', 'en-US'))?.policies).toHaveLength(1);
  });
});

describe('loadProductPage for a preset bundle (V-08)', () => {
  const bundleProjection = () => projection(false, 'malva-coffee-machine-bundle');
  const view = { productId: 'p1', sku: 'BUNDLE-1', presets: [] };

  it('loads the bundle view and no recurrence policies for the bundle shape', async () => {
    h.product.mockResolvedValue(bundleProjection());
    h.bundle.mockResolvedValue(view);
    const page = await loadProductPage('BUNDLE-1', 'en-US');
    expect(page?.product.shape).toBe('presetBundle');
    expect(page?.bundle).toEqual(view);
    expect(h.bundle).toHaveBeenCalledWith('BUNDLE-1', expect.anything(), expect.objectContaining({ country: 'US', currency: 'USD' }));
    expect(h.policies).not.toHaveBeenCalled();
    expect(page?.policies).toEqual([]);
  });

  it('a failed bundle read gives bundle null and logs pdp_bundle_failed', async () => {
    h.product.mockResolvedValue(bundleProjection());
    h.bundle.mockRejectedValue(Object.assign(new Error('boom'), { statusCode: 403 }));
    const page = await loadProductPage('BUNDLE-2', 'en-US');
    expect(page?.bundle).toBeNull();
    expect(console.error).toHaveBeenCalledWith(JSON.stringify({ event: 'pdp_bundle_failed', status: 403 }));
  });

  it('other shapes do not read the bundle and carry no bundle field', async () => {
    h.product.mockResolvedValue(projection());
    const page = await loadProductPage('POD-1', 'en-US');
    expect(h.bundle).not.toHaveBeenCalled();
    expect(page).not.toHaveProperty('bundle');
    expect(page).not.toHaveProperty('modifiers');
    expect(h.modifiers).not.toHaveBeenCalled();
    expect(h.policies).toHaveBeenCalled();
  });

  it('a ready-made coffee carries the modifiers its configuration offers; a failed read gives null and logs', async () => {
    const options = [{ id: '572a1c72-24e1-4a96-a693-d022be0cd867', name: 'Oat milk' }];
    h.modifiers.mockResolvedValueOnce(options);
    h.product.mockResolvedValue(projection(false, 'mcf-ready-drink'));
    const page = await loadProductPage('RD-1', 'en-US');
    expect(page?.product.shape).toBe('readyDrink');
    expect(page?.modifiers).toEqual(options);
    expect(h.modifiers).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1' }), 'en-US');
    h.modifiers.mockRejectedValueOnce(Object.assign(new Error('boom'), { statusCode: 403 }));
    const failed = await loadProductPage('RD-2', 'en-US');
    expect(failed?.modifiers).toBeNull();
    expect(console.error).toHaveBeenCalledWith(JSON.stringify({ event: 'pdp_modifiers_failed', status: 403 }));
  });

  it('a modifier out of stock is not offered; a failed stock read keeps every modifier and logs', async () => {
    const oat = { id: '572a1c72-24e1-4a96-a693-d022be0cd867', name: 'Oat milk' };
    const almond = { id: 'f8716393-8508-46cb-865a-7dac4731e22a', name: 'Almond milk' };
    h.product.mockResolvedValue(projection(false, 'mcf-ready-drink'));
    h.modifiers.mockResolvedValue([oat, almond]);
    h.choiceStock.mockResolvedValueOnce({ [oat.id]: 0, [almond.id]: 4 });
    expect((await loadProductPage('RD-3', 'en-US'))?.modifiers).toEqual([almond]);
    expect(h.choiceStock).toHaveBeenCalledWith([oat.id, almond.id]);
    h.choiceStock.mockRejectedValueOnce(Object.assign(new Error('boom'), { statusCode: 503 }));
    expect((await loadProductPage('RD-4', 'en-US'))?.modifiers).toEqual([oat, almond]);
    expect(console.error).toHaveBeenCalledWith(JSON.stringify({ event: 'pdp_choice_stock_failed', status: 503 }));
  });

  it('a ready-made coffee carries its flavor add-ins, in stock only; a failed read gives null and logs', async () => {
    const vanilla = { id: 'd5076b2f-0555-471f-878e-d64b53b584f5', name: 'Vanilla syrup' };
    const caramel = { id: '0b22c9df-ddf1-4ec5-b4f2-5144c26f9359', name: 'Caramel syrup' };
    h.product.mockResolvedValue(projection(false, 'mcf-ready-drink'));
    h.modifiers.mockResolvedValue([]);
    h.addIns.mockResolvedValueOnce([vanilla, caramel]);
    h.choiceStock.mockResolvedValueOnce({ [vanilla.id]: 3, [caramel.id]: 0 });
    expect((await loadProductPage('RD-5', 'en-US'))?.addIns).toEqual([vanilla]);
    expect(h.choiceStock).toHaveBeenCalledWith([vanilla.id, caramel.id]);
    h.addIns.mockRejectedValueOnce(Object.assign(new Error('boom'), { statusCode: 403 }));
    expect((await loadProductPage('RD-6', 'en-US'))?.addIns).toBeNull();
    expect(console.error).toHaveBeenCalledWith(JSON.stringify({ event: 'pdp_addins_failed', status: 403 }));
  });
});
