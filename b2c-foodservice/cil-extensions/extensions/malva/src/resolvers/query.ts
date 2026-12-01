// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
// The four public root fields (DX-06): public data only, every argument validated before it reaches a predicate.
import { pickChannel, pickRecurrencePolicy, pickReview } from '../allowlists';
import { ctGet, query, SKU_PATTERN, UUID, type Ctx } from '../ct';

const STORE_KEY_PREFIX = 'mcf-store-';
const record = (id: string, picked: unknown) => ({ id, json: JSON.stringify(picked) });

/** The sorts of storefront lib/ct/reviews.ts REVIEW_SORT. */
const REVIEW_SORT = {
  NEWEST: ['createdAt desc'],
  HIGHEST: ['rating desc', 'createdAt desc'],
  LOWEST: ['rating asc', 'createdAt desc'],
} as const;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.trunc(Number.isFinite(n) ? n : lo)));

interface Channel { id: string; key?: string; address?: { country?: string } }
interface InventoryEntry {
  sku: string; availableQuantity: number; restockableInDays?: number; expectedDelivery?: string;
  minCartQuantity?: number; maxCartQuantity?: number; supplyChannel?: { id: string; obj?: { key?: string } };
}

export const Query = {
  collectionStores: async (_p: unknown, { country }: { country: string }, ctx: Ctx) => {
    if (!/^[A-Za-z]{2}$/.test(country)) return [];
    const where = 'roles contains any ("InventorySupply")';
    const res = await ctGet<{ results: Channel[] }>(ctx, `/channels${query({ where, limit: 500 })}`);
    const want = country.toUpperCase();
    return res.results
      .filter((c) => c.key?.startsWith(STORE_KEY_PREFIX) && (c.address?.country ?? 'US') === want)
      .map((c) => record(c.id, pickChannel(c)));
  },

  storeStock: async (_p: unknown, { skus }: { skus: string[] }, ctx: Ctx) => {
    if (skus.length > 50) return [];
    const valid = [...new Set(skus.filter((s) => SKU_PATTERN.test(s)))];
    if (valid.length === 0) return [];
    const where = `sku in (${valid.map((s) => `"${s}"`).join(', ')})`;
    const res = await ctGet<{ results: InventoryEntry[] }>(ctx, `/inventory${query({ where, limit: 500, expand: 'supplyChannel' })}`);
    return res.results.map((e) => ({
      sku: e.sku,
      channelId: e.supplyChannel?.id ?? null,
      channelKey: e.supplyChannel?.obj?.key ?? null,
      availableQuantity: e.availableQuantity,
      restockableInDays: e.restockableInDays ?? null,
      expectedDelivery: e.expectedDelivery ?? null,
      minCartQuantity: e.minCartQuantity ?? null,
      maxCartQuantity: e.maxCartQuantity ?? null,
    }));
  },

  recurrencePolicies: async (_p: unknown, _a: unknown, ctx: Ctx) => {
    const res = await ctGet<{ results: { id: string }[] }>(ctx, `/recurrence-policies${query({ limit: 100 })}`);
    return res.results.map((p) => record(p.id, pickRecurrencePolicy(p)));
  },

  productReviews: async (
    _p: unknown,
    args: { productId: string; offset?: number; limit?: number; sort?: keyof typeof REVIEW_SORT },
    ctx: Ctx,
  ) => {
    if (!UUID.test(args.productId)) return { total: 0, reviews: [] };
    const limit = clamp(args.limit ?? 5, 1, 20);
    const offset = clamp(args.offset ?? 0, 0, 10_000);
    const res = await ctGet<{ results: { id: string }[]; total?: number }>(
      ctx,
      `/reviews${query({
        where: 'target(typeId="product" and id=:id) and includedInStatistics=true',
        'var.id': args.productId,
        sort: [...REVIEW_SORT[args.sort ?? 'NEWEST']],
        limit, offset, withTotal: 'true',
      })}`,
    );
    return { total: res.total ?? res.results.length, reviews: res.results.map((r) => record(r.id, pickReview(r))) };
  },
};
