// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
import { batchProjection, type Projection } from '../batch';
import type { Ctx } from '../ct';

interface Parent { id?: string; _ctId?: string }

const variantsOf = (p: Projection) => [p.masterVariant, ...(p.variants ?? [])];

export const Product = {
  /** The hidden commercetools id (DX-07). No HTTP call. */
  ctId: (p: Parent): string => {
    if (!p._ctId) throw new Error('malva_missing_ctid');
    return p._ctId;
  },

  ratingStats: async (p: Parent, _a: unknown, ctx: Ctx) => {
    const projection = p._ctId ? await batchProjection(ctx, p._ctId) : null;
    const s = projection?.reviewRatingStatistics;
    if (!s || !(s.count > 0)) return null;
    const d = s.ratingsDistribution ?? {};
    return {
      average: s.averageRating, count: s.count,
      oneStar: d['1'] ?? 0, twoStars: d['2'] ?? 0, threeStars: d['3'] ?? 0, fourStars: d['4'] ?? 0, fiveStars: d['5'] ?? 0,
    };
  },

  /**
   * Recurring prices of every variant for one currency and country; one per SKU and policy (the first wins, as the app's mapRecurring does).
   * The projection must be read WITH a price selection: without priceCurrency and priceCountry, commercetools returns no
   * `recurrencePrices` at all (measured live: 0 instead of 15 for a pod), and the product page hides the Subscribe card.
   */
  recurringPrices: async (p: Parent, args: { currency: string; country: string }, ctx: Ctx) => {
    if (!/^[A-Za-z]{3}$/.test(args.currency) || !/^[A-Za-z]{2}$/.test(args.country) || !p._ctId) return [];
    const currency = args.currency.toUpperCase();
    const country = args.country.toUpperCase();
    const projection = await batchProjection(ctx, p._ctId, { priceCurrency: currency, priceCountry: country });
    if (!projection) return [];
    const out: { sku: string; policyId: string; value: { centAmount: number; currencyCode: string } }[] = [];
    for (const v of variantsOf(projection)) {
      if (!v.sku) continue;
      for (const r of v.recurrencePrices ?? []) {
        const policyId = r.recurrencePolicy?.id;
        if (!policyId || r.value.currencyCode !== currency) continue;
        if (r.country !== undefined && r.country !== country) continue;
        if (out.some((x) => x.sku === v.sku && x.policyId === policyId)) continue;
        out.push({ sku: v.sku, policyId, value: { centAmount: r.value.centAmount, currencyCode: r.value.currencyCode } });
      }
    }
    return out;
  },

  /** The master variant (id 1) and every other variant that has a SKU. */
  variantRefs: async (p: Parent, _a: unknown, ctx: Ctx) => {
    const projection = p._ctId ? await batchProjection(ctx, p._ctId) : null;
    if (!projection) return [];
    return variantsOf(projection).filter((v) => v.sku).map((v) => ({ sku: v.sku as string, variantId: v.id }));
  },
};
