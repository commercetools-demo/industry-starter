// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.

/**
 * Pure planning for the SKU migration (`npm run seed:migrate-skus`): every SKU loses its "-" characters, on the Product Variants
 * and on everything that names a SKU. No I/O here; `migrate-skus.ts` reads the project and applies the plan.
 *
 * What names a SKU in commercetools, and how each is moved (commercetools docs):
 *  - Product Variant: `setSku` (one action per variant; `staged: false` sets current and staged together).
 *  - Inventory Entry: has no action to change its SKU, and the SKU is how it is matched to the variant (one entry per SKU and supply
 *    channel). It is re-created with the new SKU and every other field copied, then the old one is deleted. Its key moves with it.
 *    This happens BEFORE the variant's `setSku`: the platform refuses to change a SKU while an inventory entry names it (an entry may
 *    name a SKU that no variant has yet).
 *  - Standalone Price: `sku` cannot be changed either; re-created the same way.
 *  - Product Selection: a product assignment's variant selection and exclusion list SKUs (`setVariantSelection`, `setVariantExclusion`).
 *  - Cart and Product Discounts: predicates can name SKUs (`sku in ("A-1")`); the quoted SKU is replaced.
 * Not changed, on purpose: Orders (a record of what was sold), the Line Items of existing Carts (a snapshot; new lines use the new
 * SKU), variant keys and inventory keys (identifiers of their own, not SKUs).
 *
 * Restartable: a dependent resource is moved when its SKU has a "-" and the SKU without dashes is a SKU some variant now has, so a
 * second run after a partial failure finishes the job and a run after a complete one changes nothing.
 */
export const stripDashes = (sku: string): string => sku.replace(/-/g, '');

export interface VariantRef { productId: string; productKey?: string; variantId: number; sku?: string; inCurrent: boolean }

export interface SkuPlan {
  /** old SKU -> new SKU, for the SKUs that change. */
  map: Map<string, string>;
  /** Every SKU a variant has after the migration. */
  finalSkus: Set<string>;
  /** Two SKUs that would become the same, or a new SKU that another variant already has. The migration refuses to run. */
  conflicts: string[];
}

/** The SKU plan from every variant of every product (current and staged, so a staged-only variant is included). */
export function planSkus(variants: VariantRef[]): SkuPlan {
  const map = new Map<string, string>();
  const owners = new Map<string, string>(); // final SKU -> the old SKU that produces it
  const conflicts: string[] = [];
  const seen = new Set<string>();
  for (const v of variants) {
    if (!v.sku || seen.has(v.sku)) continue;
    seen.add(v.sku);
    const next = stripDashes(v.sku);
    const prior = owners.get(next);
    if (prior !== undefined && prior !== v.sku) conflicts.push(`"${prior}" and "${v.sku}" would both become "${next}"`);
    owners.set(next, v.sku);
    if (next !== v.sku) map.set(v.sku, next);
  }
  return { map, finalSkus: new Set(owners.keys()), conflicts };
}

/** The variant `setSku` actions of one product. `staged: false` when the variant is in the current data (sets both). */
export function planVariantActions(product: { variants: VariantRef[] }, map: Map<string, string>): Record<string, unknown>[] {
  const done = new Set<number>();
  const actions: Record<string, unknown>[] = [];
  for (const v of product.variants) {
    if (!v.sku || done.has(v.variantId)) continue;
    const next = map.get(v.sku);
    if (!next) continue;
    done.add(v.variantId);
    actions.push({ action: 'setSku', variantId: v.variantId, sku: next, staged: !v.inCurrent });
  }
  return actions;
}

/** The new SKU of a dependent resource (inventory entry, standalone price, selection), or null when it does not change. */
export function targetSku(sku: string, plan: Pick<SkuPlan, 'map' | 'finalSkus'>): string | null {
  const viaMap = plan.map.get(sku);
  if (viaMap) return viaMap;
  // A restart: the variant already has the new SKU, the dependent resource still has the old one.
  const stripped = stripDashes(sku);
  return stripped !== sku && plan.finalSkus.has(stripped) ? stripped : null;
}

type Obj = Record<string, unknown>;

/** The draft of the inventory entry that replaces `entry` (same channel, stock, limits, restock data, custom fields, key). */
export function inventoryDraft(entry: Obj, sku: string): Obj {
  const ref = (r: unknown) => (r && typeof r === 'object' && 'id' in r ? { typeId: (r as Obj).typeId, id: (r as Obj).id } : undefined);
  const custom = entry.custom as { type?: unknown; fields?: Obj } | undefined;
  const pick = (name: string) => (entry[name] !== undefined && entry[name] !== null ? { [name]: entry[name] } : {});
  return {
    sku,
    ...pick('key'),
    ...(entry.supplyChannel ? { supplyChannel: ref(entry.supplyChannel) } : {}),
    quantityOnStock: entry.quantityOnStock,
    ...pick('minCartQuantity'),
    ...pick('maxCartQuantity'),
    ...pick('restockableInDays'),
    ...pick('expectedDelivery'),
    ...pick('reservationExpirationInMinutes'),
    ...pick('stockLevels'),
    ...(custom?.type ? { custom: { type: ref(custom.type), fields: custom.fields ?? {} } } : {}),
  };
}

/** The draft of the standalone price that replaces `price` (staged changes are not carried; the caller reports them). */
export function standalonePriceDraft(price: Obj, sku: string): Obj {
  const ref = (r: unknown) => (r && typeof r === 'object' && 'id' in r ? { typeId: (r as Obj).typeId, id: (r as Obj).id } : undefined);
  const custom = price.custom as { type?: unknown; fields?: Obj } | undefined;
  const value = price.value as Obj;
  const pick = (name: string) => (price[name] !== undefined && price[name] !== null ? { [name]: price[name] } : {});
  const money = (m: Obj) => ({ currencyCode: m.currencyCode, centAmount: m.centAmount, ...(m.type === 'highPrecision' ? { type: 'highPrecision', preciseAmount: m.preciseAmount, fractionDigits: m.fractionDigits } : {}) });
  return {
    sku,
    ...pick('key'),
    value: money(value),
    ...pick('country'),
    ...(price.customerGroup ? { customerGroup: ref(price.customerGroup) } : {}),
    ...(price.channel ? { channel: ref(price.channel) } : {}),
    ...(price.recurrencePolicy ? { recurrencePolicy: ref(price.recurrencePolicy) } : {}),
    ...pick('validFrom'),
    ...pick('validUntil'),
    ...(Array.isArray(price.tiers) && price.tiers.length
      ? { tiers: (price.tiers as Obj[]).map((t) => ({ minimumQuantity: t.minimumQuantity, value: money(t.value as Obj) })) }
      : {}),
    ...(custom?.type ? { custom: { type: ref(custom.type), fields: custom.fields ?? {} } } : {}),
    ...pick('active'),
  };
}

/** A SKU list with every migrated SKU replaced, or null when nothing in it changes. */
export function remapSkus(skus: string[] | undefined, plan: Pick<SkuPlan, 'map' | 'finalSkus'>): string[] | null {
  if (!skus?.length) return null;
  let changed = false;
  const out = skus.map((s) => {
    const next = targetSku(s, plan);
    if (next) changed = true;
    return next ?? s;
  });
  return changed ? out : null;
}

/** A predicate with every quoted migrated SKU replaced (`"A-1"` -> `"A1"`), or null when it names none. */
export function remapPredicate(predicate: string | undefined, plan: Pick<SkuPlan, 'map' | 'finalSkus'>): string | null {
  if (!predicate) return null;
  let changed = false;
  const out = predicate.replace(/"((?:[^"\\]|\\.)*)"/g, (whole, inner: string) => {
    const next = inner.includes('-') ? targetSku(inner, plan) : null;
    if (!next) return whole;
    changed = true;
    return `"${next}"`;
  });
  return changed ? out : null;
}
