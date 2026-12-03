// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
import { describe, expect, it } from 'vitest';
import type { Res } from './api';
import { variantRefs } from './migrate-skus';
import {
  inventoryDraft, planSkus, planVariantActions, remapPredicate, remapSkus, standalonePriceDraft, stripDashes, targetSku, type VariantRef,
} from './sku-migration';

const v = (variantId: number, sku: string | undefined, inCurrent = true): VariantRef => ({ productId: 'p1', variantId, ...(sku ? { sku } : {}), inCurrent });

describe('SKU migration plan', () => {
  it('removes every dash and keeps SKUs without one', () => {
    expect(stripDashes('MCF-COF-ETHI-250-WB')).toBe('MCFCOFETHI250WB');
    const plan = planSkus([v(1, 'MCF-POD-EMBER-50'), v(2, '100001'), v(3, undefined)]);
    expect([...plan.map]).toEqual([['MCF-POD-EMBER-50', 'MCFPODEMBER50']]);
    expect([...plan.finalSkus].sort()).toEqual(['100001', 'MCFPODEMBER50']);
    expect(plan.conflicts).toEqual([]);
  });

  it('refuses two SKUs that would become the same, and a new SKU another variant already has', () => {
    expect(planSkus([v(1, 'AB-C'), v(2, 'A-BC')]).conflicts).toHaveLength(1);
    expect(planSkus([v(1, 'AB-1'), v(2, 'AB1')]).conflicts).toHaveLength(1);
  });

  it('one setSku per changed variant: current and staged together, staged only for a variant not yet published', () => {
    const plan = planSkus([v(1, 'A-1'), v(2, 'B-2', false), v(3, 'C3')]);
    expect(planVariantActions({ variants: [v(1, 'A-1'), v(2, 'B-2', false), v(3, 'C3')] }, plan.map)).toEqual([
      { action: 'setSku', variantId: 1, sku: 'A1', staged: false },
      { action: 'setSku', variantId: 2, sku: 'B2', staged: true },
    ]);
  });

  it('a dependent SKU moves on the first run and on a restart (the variant already renamed), never otherwise', () => {
    const first = planSkus([v(1, 'A-1')]);
    expect(targetSku('A-1', first)).toBe('A1');
    const restart = planSkus([v(1, 'A1')]);
    expect(targetSku('A-1', restart)).toBe('A1');
    expect(targetSku('Z-9', restart)).toBeNull(); // an inventory SKU no variant has: left alone
    expect(targetSku('A1', restart)).toBeNull();
  });
});

describe('variantRefs', () => {
  it('lists staged variants, marks which are published, and adds a current SKU that differs from the staged one', () => {
    const product = {
      id: 'p1', version: 3, key: 'k',
      masterData: {
        current: { masterVariant: { id: 1, sku: 'A-1-OLD' }, variants: [] },
        staged: { masterVariant: { id: 1, sku: 'A-1' }, variants: [{ id: 2, sku: 'B-2' }] },
      },
    } as unknown as Res;
    expect(variantRefs(product)).toEqual([
      { productId: 'p1', productKey: 'k', variantId: 1, sku: 'A-1', inCurrent: true },
      { productId: 'p1', productKey: 'k', variantId: 2, sku: 'B-2', inCurrent: false },
      { productId: 'p1', variantId: 1, sku: 'A-1-OLD', inCurrent: true },
    ]);
  });
});

describe('dependent resources', () => {
  const plan = planSkus([v(1, 'MCF-POD-EMBER-50'), v(2, 'MCF-POD-EMBER-10')]);

  it('the replacement inventory entry keeps channel, stock, limits, restock data, custom fields and key', () => {
    const entry = {
      id: 'i1', version: 4, key: 'mcf-inv-MCF-POD-EMBER-50-soho', sku: 'MCF-POD-EMBER-50',
      supplyChannel: { typeId: 'channel', id: 'ch1', obj: {} }, quantityOnStock: 40, availableQuantity: 38, reservations: [],
      minCartQuantity: 1, maxCartQuantity: 10, restockableInDays: 3, expectedDelivery: null,
      custom: { type: { typeId: 'type', id: 't1' }, fields: { bin: 'A3' } },
    };
    expect(inventoryDraft(entry, 'MCFPODEMBER50')).toEqual({
      sku: 'MCFPODEMBER50', key: 'mcf-inv-MCF-POD-EMBER-50-soho', supplyChannel: { typeId: 'channel', id: 'ch1' }, quantityOnStock: 40,
      minCartQuantity: 1, maxCartQuantity: 10, restockableInDays: 3, custom: { type: { typeId: 'type', id: 't1' }, fields: { bin: 'A3' } },
    });
  });

  it('the replacement standalone price keeps value, scope, validity, tiers and key', () => {
    const price = {
      id: 's1', version: 1, key: 'sp-1', sku: 'MCF-POD-EMBER-50', value: { type: 'centPrecision', currencyCode: 'USD', centAmount: 1500, fractionDigits: 2 },
      country: 'US', channel: { typeId: 'channel', id: 'ch1' }, validFrom: '2026-01-01T00:00:00.000Z',
      tiers: [{ minimumQuantity: 3, value: { type: 'centPrecision', currencyCode: 'USD', centAmount: 1400, fractionDigits: 2 } }], active: true,
    };
    expect(standalonePriceDraft(price, 'MCFPODEMBER50')).toEqual({
      sku: 'MCFPODEMBER50', key: 'sp-1', value: { currencyCode: 'USD', centAmount: 1500 }, country: 'US', channel: { typeId: 'channel', id: 'ch1' },
      validFrom: '2026-01-01T00:00:00.000Z', tiers: [{ minimumQuantity: 3, value: { currencyCode: 'USD', centAmount: 1400 } }], active: true,
    });
  });

  it('variant selection SKU lists and discount predicates are rewritten; untouched ones give null', () => {
    expect(remapSkus(['MCF-POD-EMBER-50', 'OTHER'], plan)).toEqual(['MCFPODEMBER50', 'OTHER']);
    expect(remapSkus(['OTHER'], plan)).toBeNull();
    expect(remapPredicate('sku in ("MCF-POD-EMBER-50", "MCF-POD-EMBER-10") and quantity > 1', plan)).toBe('sku in ("MCFPODEMBER50", "MCFPODEMBER10") and quantity > 1');
    expect(remapPredicate('categories.id = "abc-def"', plan)).toBeNull();
    expect(remapPredicate(undefined, plan)).toBeNull();
  });
});
