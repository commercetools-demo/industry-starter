// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
// Per-request batching of product reads (D4): ids asked for in the same tick go out as one projection read.
import { ctGet, query, UUID, type Ctx } from './ct';

export interface Projection {
  id: string;
  masterVariant: Variant;
  variants?: Variant[];
  reviewRatingStatistics?: { averageRating: number; count: number; ratingsDistribution?: Record<string, number> };
}
export interface Variant {
  id: number;
  sku?: string;
  recurrencePrices?: { recurrencePolicy?: { id: string }; value: { centAmount: number; currencyCode: string }; country?: string }[];
}

const CHUNK = 50;

interface Waiter { id: string; resolve: (p: Projection | null) => void; reject: (e: unknown) => void }
interface Batch { ctx: Ctx; extra: Record<string, string>; waiters: Waiter[] }

const batches = new Map<string, Batch>();

async function run(b: Batch): Promise<void> {
  const ids = [...new Set(b.waiters.map((w) => w.id))];
  const found = new Map<string, Projection>();
  try {
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK);
      const where = `id in (${chunk.map((id) => `"${id}"`).join(', ')})`;
      const res = await ctGet<{ results: Projection[] }>(b.ctx, `/product-projections${query({ where, limit: chunk.length, staged: 'false', ...b.extra })}`);
      for (const p of res.results) found.set(p.id, p);
    }
  } catch (e) {
    for (const w of b.waiters) w.reject(e);
    return;
  }
  for (const w of b.waiters) w.resolve(found.get(w.id) ?? null);
}

/**
 * One projection per id. Calls made in the same tick with the same `extra` query parameters share one GET (chunks of 50 ids).
 * An id that is not a UUID resolves to null without a fetch. `extra` carries the price selection (priceCurrency, priceCountry).
 */
export function batchProjection(ctx: Ctx, id: string, extra: Record<string, string> = {}): Promise<Projection | null> {
  if (!UUID.test(id)) return Promise.resolve(null);
  const key = JSON.stringify(Object.entries(extra).sort());
  return new Promise((resolve, reject) => {
    let b = batches.get(key);
    if (!b) {
      b = { ctx, extra, waiters: [] };
      const created = b;
      batches.set(key, created);
      // Not queueMicrotask: the CIL sandbox does not provide it (every batched field failed with "Unexpected error." live).
      void Promise.resolve().then(() => {
        batches.delete(key);
        return run(created);
      });
    }
    b.waiters.push({ id, resolve, reject });
  });
}
