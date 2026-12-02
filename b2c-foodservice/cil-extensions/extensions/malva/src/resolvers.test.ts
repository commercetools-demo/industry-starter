// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetTokenCacheForTest } from './ct';
import { resolvers } from './extension';
import { CID, PID, makeCtx, stubFetch } from './test-helpers';

const { Product, Query, Customer } = resolvers;

beforeEach(() => {
  resetTokenCacheForTest();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllGlobals());

const projection = {
  id: PID,
  reviewRatingStatistics: { averageRating: 4.5, count: 4, ratingsDistribution: { '1': 0, '2': 0, '3': 1, '4': 1, '5': 2 } },
  masterVariant: {
    id: 1, sku: 'POD-10',
    recurrencePrices: [
      { recurrencePolicy: { id: 'pol-4w' }, value: { centAmount: 895, currencyCode: 'USD' } },
      { recurrencePolicy: { id: 'pol-4w' }, value: { centAmount: 999, currencyCode: 'USD' } },
      { recurrencePolicy: { id: 'pol-8w' }, value: { centAmount: 850, currencyCode: 'CAD' } },
    ],
  },
  variants: [
    { id: 2, sku: 'POD-50', recurrencePrices: [{ recurrencePolicy: { id: 'pol-4w' }, value: { centAmount: 4000, currencyCode: 'USD' }, country: 'US' }] },
    { id: 3 }, // no SKU: left out
  ],
};

describe('Product', () => {
  it('ctId returns the hidden commercetools id', () => {
    expect(Product.ctId({ _ctId: PID })).toBe(PID);
  });

  it('ratingStats maps the distribution to oneStar..fiveStars', async () => {
    stubFetch(() => ({ body: { results: [projection] } }));
    expect(await Product.ratingStats({ _ctId: PID }, {}, makeCtx())).toEqual({
      average: 4.5, count: 4, oneStar: 0, twoStars: 0, threeStars: 1, fourStars: 1, fiveStars: 2,
    });
  });

  it('ratingStats is null for a product without reviews', async () => {
    stubFetch(() => ({ body: { results: [{ ...projection, reviewRatingStatistics: undefined }] } }));
    expect(await Product.ratingStats({ _ctId: PID }, {}, makeCtx())).toBeNull();
    stubFetch(() => ({ body: { results: [{ ...projection, reviewRatingStatistics: { averageRating: 0, count: 0 } }] } }));
    expect(await Product.ratingStats({ _ctId: PID }, {}, makeCtx())).toBeNull();
  });

  it('an invalid _ctId returns null without a fetch', async () => {
    const f = stubFetch(() => ({ body: { results: [] } }));
    expect(await Product.ratingStats({ _ctId: 'nope" or 1=1' }, {}, makeCtx())).toBeNull();
    expect(await Product.variantRefs({ _ctId: undefined }, {}, makeCtx())).toEqual([]);
    expect(f.calls).toHaveLength(0);
  });

  it('recurringPrices returns the subscription prices of the requested market', async () => {
    stubFetch(() => ({ body: { results: [projection] } }));
    const us = await Product.recurringPrices({ _ctId: PID }, { currency: 'USD', country: 'US' }, makeCtx());
    expect(us).toEqual([
      { sku: 'POD-10', policyId: 'pol-4w', value: { centAmount: 895, currencyCode: 'USD' } }, // the first price per SKU and policy wins
      { sku: 'POD-50', policyId: 'pol-4w', value: { centAmount: 4000, currencyCode: 'USD' } },
    ]);
    const ca = await Product.recurringPrices({ _ctId: PID }, { currency: 'CAD', country: 'CA' }, makeCtx());
    expect(ca).toEqual([{ sku: 'POD-10', policyId: 'pol-8w', value: { centAmount: 850, currencyCode: 'CAD' } }]);
  });

  it('recurringPrices reads the projection with the price selection of the requested market', async () => {
    // commercetools returns recurrencePrices only when priceCurrency and priceCountry are set; the stub mirrors that.
    const f = stubFetch((url) => ({
      body: { results: [url.searchParams.get('priceCurrency') && url.searchParams.get('priceCountry') ? projection : { ...projection, masterVariant: { id: 1, sku: 'POD-10' }, variants: [] }] },
    }));
    const us = await Product.recurringPrices({ _ctId: PID }, { currency: 'usd', country: 'us' }, makeCtx());
    expect(us).toHaveLength(2);
    expect(f.calls[0]!.searchParams.get('priceCurrency')).toBe('USD');
    expect(f.calls[0]!.searchParams.get('priceCountry')).toBe('US');
  });

  it('a product without recurring prices returns an empty list', async () => {
    stubFetch(() => ({ body: { results: [{ id: PID, masterVariant: { id: 1, sku: 'A' } }] } }));
    expect(await Product.recurringPrices({ _ctId: PID }, { currency: 'USD', country: 'US' }, makeCtx())).toEqual([]);
  });

  it('recurringPrices ignores a malformed market without a fetch', async () => {
    const f = stubFetch(() => ({ body: { results: [] } }));
    expect(await Product.recurringPrices({ _ctId: PID }, { currency: 'US', country: 'USA' }, makeCtx())).toEqual([]);
    expect(f.calls).toHaveLength(0);
  });

  it('variantRefs lists the master variant with id 1 and every other variant that has a SKU', async () => {
    stubFetch(() => ({ body: { results: [projection] } }));
    expect(await Product.variantRefs({ _ctId: PID }, {}, makeCtx())).toEqual([
      { sku: 'POD-10', variantId: 1 }, { sku: 'POD-50', variantId: 2 },
    ]);
  });
});

describe('Query.collectionStores and recurrencePolicies', () => {
  const channels = [
    { id: 'c1', key: 'mcf-store-nyc', roles: ['InventorySupply'], name: { 'en-US': 'NYC' }, address: { country: 'US', city: 'NYC' }, createdBy: { x: 1 }, reviewRatingStatistics: {} },
    { id: 'c2', key: 'mcf-store-la', roles: ['InventorySupply'], address: { country: 'US' } },
    { id: 'c3', key: 'mcf-brand-warehouse', roles: ['InventorySupply'], address: { country: 'US' } },
  ];

  it('collectionStores(US) returns only the mcf-store- channels of that country, allowlisted', async () => {
    stubFetch(() => ({ body: { results: channels } }));
    const out = await Query.collectionStores(null, { country: 'US' }, makeCtx());
    expect(out.map((r) => r.id)).toEqual(['c1', 'c2']);
    expect(out[0]!.json).not.toContain('createdBy');
    expect(out[0]!.json).not.toContain('reviewRatingStatistics');
  });

  it('collectionStores(CA) returns an empty list; a bad country makes no fetch', async () => {
    const f = stubFetch(() => ({ body: { results: channels } }));
    expect(await Query.collectionStores(null, { country: 'CA' }, makeCtx())).toEqual([]);
    const n = f.calls.length;
    expect(await Query.collectionStores(null, { country: 'USA' }, makeCtx())).toEqual([]);
    expect(f.calls).toHaveLength(n);
  });

  it('recurrencePolicies returns allowlisted records', async () => {
    stubFetch(() => ({ body: { results: [{ id: 'p1', key: 'k', name: { 'en-US': 'Monthly' }, schedule: { type: 'standard', intervalUnit: 'Months', value: 1 }, createdBy: { a: 1 }, lastModifiedBy: { a: 1 } }] } }));
    const [r] = await Query.recurrencePolicies(null, {}, makeCtx());
    expect(JSON.parse(r!.json)).toEqual({ id: 'p1', key: 'k', name: { 'en-US': 'Monthly' }, schedule: { type: 'standard', intervalUnit: 'Months', value: 1 } });
  });
});

describe('Query.storeStock', () => {
  const entries = [
    { sku: 'A', availableQuantity: 40, restockableInDays: 3, minCartQuantity: 1 },
    { sku: 'A', availableQuantity: 5, supplyChannel: { id: 'c1', obj: { key: 'mcf-store-nyc' } } },
    { sku: 'A', availableQuantity: 0, supplyChannel: { id: 'c2', obj: { key: 'mcf-store-la' } } },
  ];

  it('returns the online entry with channelId null and one entry per store channel', async () => {
    stubFetch(() => ({ body: { results: entries } }));
    const out = await Query.storeStock(null, { skus: ['A'] }, makeCtx());
    expect(out).toHaveLength(3);
    expect(out[0]).toMatchObject({ sku: 'A', channelId: null, channelKey: null, availableQuantity: 40, restockableInDays: 3, minCartQuantity: 1, maxCartQuantity: null });
    expect(out.slice(1).map((e) => e.channelKey)).toEqual(['mcf-store-nyc', 'mcf-store-la']);
  });

  it('more than 50 SKUs return an empty list without a fetch', async () => {
    const f = stubFetch(() => ({ body: { results: entries } }));
    expect(await Query.storeStock(null, { skus: Array.from({ length: 51 }, (_, i) => `S${i}`) }, makeCtx())).toEqual([]);
    expect(f.calls).toHaveLength(0);
  });

  it('an invalid SKU is ignored and never reaches the predicate', async () => {
    const f = stubFetch(() => ({ body: { results: [] } }));
    await Query.storeStock(null, { skus: ['A', 'x" or sku<>"'] }, makeCtx());
    expect(f.calls[0]!.searchParams.get('where')).toBe('sku in ("A")');
    const n = f.calls.length;
    expect(await Query.storeStock(null, { skus: ['bad sku!'] }, makeCtx())).toEqual([]);
    expect(f.calls).toHaveLength(n);
  });
});

describe('Query.productReviews', () => {
  const review = {
    id: 'r1', rating: 5, title: 'Great', text: 'Loved it', authorName: 'Sam', createdAt: '2026-01-01T00:00:00Z', locale: 'en-US',
    customer: { typeId: 'customer', id: CID }, uniquenessValue: `${CID}:${PID}`, target: { typeId: 'product', id: PID },
    createdBy: { clientId: 'x' }, custom: { fields: { verifiedPurchase: true } },
  };

  it('a review record never contains customer, uniquenessValue or an email', async () => {
    stubFetch(() => ({ body: { results: [review], total: 1 } }));
    const page = await Query.productReviews(null, { productId: PID }, makeCtx());
    expect(page.total).toBe(1);
    const json = page.reviews[0]!.json;
    expect(json).not.toContain('"customer"');
    expect(json).not.toContain('uniquenessValue');
    expect(json).not.toContain(CID);
    expect(json).not.toContain('@');
    expect(JSON.parse(json).custom.fields.verifiedPurchase).toBe(true);
  });

  it('sorts newest, highest and lowest as listProductReviews does', async () => {
    const f = stubFetch(() => ({ body: { results: [], total: 0 } }));
    for (const sort of ['NEWEST', 'HIGHEST', 'LOWEST'] as const) await Query.productReviews(null, { productId: PID, sort }, makeCtx());
    expect(f.calls.map((u) => u.searchParams.getAll('sort'))).toEqual([
      ['createdAt desc'], ['rating desc', 'createdAt desc'], ['rating asc', 'createdAt desc'],
    ]);
    expect(f.calls[0]!.searchParams.get('where')).toBe('target(typeId="product" and id=:id) and includedInStatistics=true');
    expect(f.calls[0]!.searchParams.get('var.id')).toBe(PID);
  });

  it('a non-UUID productId returns total 0 without a fetch', async () => {
    const f = stubFetch(() => ({ body: { results: [], total: 0 } }));
    expect(await Query.productReviews(null, { productId: 'x" or 1=1' }, makeCtx())).toEqual({ total: 0, reviews: [] });
    expect(f.calls).toHaveLength(0);
  });

  it('productReviews clamps limit and offset', async () => {
    const f = stubFetch(() => ({ body: { results: [], total: 0 } }));
    await Query.productReviews(null, { productId: PID, limit: 500, offset: 9_999_999 }, makeCtx());
    await Query.productReviews(null, { productId: PID, limit: -3, offset: -10 }, makeCtx());
    expect(f.calls.map((u) => [u.searchParams.get('limit'), u.searchParams.get('offset')])).toEqual([['20', '10000'], ['1', '0']]);
  });
});

describe('Customer.subscriptions', () => {
  const order = {
    id: 'ro1', version: 3, recurringOrderState: 'Active', schedule: { type: 'standard', intervalUnit: 'Weeks', value: 4 },
    customer: { typeId: 'customer', id: CID }, customerEmail: 'a@b.c', createdBy: { x: 1 }, billingAddress: { city: 'X' },
    cart: { typeId: 'cart', id: 'cart1', obj: { id: 'cart1', customerEmail: 'a@b.c', shippingAddress: { city: 'Y' }, totalPrice: { centAmount: 100, currencyCode: 'USD' }, lineItems: [] } },
  };

  it("reads only the parent customer's recurring orders", async () => {
    const f = stubFetch(() => ({ body: { results: [order] } }));
    await Customer.subscriptions({ _ctId: CID }, { customerId: 'someone-else' }, makeCtx());
    const u = f.calls[0]!;
    expect(u.searchParams.get('where')).toBe('customer(id=:customerId)');
    expect(u.searchParams.get('var.customerId')).toBe(CID);
    expect(u.searchParams.getAll('expand')).toEqual(['cart', 'originOrder']);
  });

  it('a subscription record never contains customer, customerEmail, an address or audit fields', async () => {
    stubFetch(() => ({ body: { results: [order] } }));
    const [r] = await Customer.subscriptions({ _ctId: CID }, {}, makeCtx());
    for (const banned of ['customer"', 'customerEmail', 'a@b.c', 'Address', 'createdBy', CID]) expect(r!.json).not.toContain(banned);
    expect(JSON.parse(r!.json)).toMatchObject({ id: 'ro1', version: 3, recurringOrderState: 'Active' });
  });

  it('an invalid or missing parent id returns an empty list without a fetch', async () => {
    const f = stubFetch(() => ({ body: { results: [] } }));
    expect(await Customer.subscriptions({ _ctId: 'x" or 1=1' }, {}, makeCtx())).toEqual([]);
    expect(await Customer.subscriptions({}, {}, makeCtx())).toEqual([]);
    expect(f.calls).toHaveLength(0);
  });
});
