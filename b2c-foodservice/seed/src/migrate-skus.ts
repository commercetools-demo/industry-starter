// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { sdkApi, type Api, type Res } from './api';
import { connectRoot, fail, isMainModule, loadEnv, parseArgs, Runner, SEED_DIR, sleep } from './lib';
import {
  inventoryDraft, planSkus, planVariantActions, remapPredicate, remapSkus, standalonePriceDraft, targetSku, type SkuPlan, type VariantRef,
} from './sku-migration';

/**
 * Removes every "-" from every SKU of the live project, and moves everything that names a SKU along (see `sku-migration.ts`).
 * Live project only: the seed's own data still generates the old SKUs, so `npm run seed` afterwards writes them back.
 *
 *   npm run seed:migrate-skus -- --dry-run                      # read only: prints the plan, writes sku-migration-map.json
 *   npm run seed:migrate-skus -- --confirm <projectKey>         # applies it
 *
 * Order per product: its inventory entries and standalone prices move to the new SKU first (commercetools refuses `setSku` while an
 * inventory entry names the old SKU), then its variants get the new SKU. Refuses to start when two SKUs would become the same.
 * Restartable after a failure (run it again).
 */
type Root = Awaited<ReturnType<typeof connectRoot>>;
type Obj = Record<string, unknown>;
const PAGE = 200;
export const MAP_FILE = path.join(SEED_DIR, 'sku-migration-map.json');

interface Variant { id: number; sku?: string }
const variantsOf = (data: Obj | undefined): Variant[] =>
  data ? [data.masterVariant as Variant, ...((data.variants as Variant[]) ?? [])].filter(Boolean) : [];

/** Every variant of a product (staged first, so staged-only variants count), marked when it also exists in the current data. */
export function variantRefs(product: Res): VariantRef[] {
  const md = product.masterData as { current?: Obj; staged?: Obj };
  const current = new Map(variantsOf(md.current).map((v) => [v.id, v]));
  const refs: VariantRef[] = [];
  for (const v of variantsOf(md.staged)) {
    refs.push({ productId: product.id, ...(product.key ? { productKey: product.key } : {}), variantId: v.id, ...(v.sku ? { sku: v.sku } : {}), inCurrent: current.has(v.id) });
  }
  // A current variant whose SKU differs from its staged one (unpublished SKU edit): migrate that SKU too, on current only.
  for (const v of current.values()) {
    const staged = refs.find((r) => r.variantId === v.id);
    if (v.sku && staged?.sku !== v.sku) refs.push({ productId: product.id, variantId: v.id, sku: v.sku, inCurrent: true });
  }
  return refs;
}

async function pageAll(get: (offset: number) => Promise<{ results: Obj[] }>): Promise<Obj[]> {
  const out: Obj[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { results } = await get(offset);
    out.push(...results);
    if (results.length < PAGE) return out;
  }
}

const hasDash = (r: Obj) => typeof r.sku === 'string' && r.sku.includes('-');
const channelId = (r: Obj) => ((r.supplyChannel as { id?: string } | undefined)?.id ?? '');

function groupBySku(items: Obj[]): Map<string, Obj[]> {
  const out = new Map<string, Obj[]>();
  for (const i of items) out.set(String(i.sku), [...(out.get(String(i.sku)) ?? []), i]);
  return out;
}

/** Re-creates an inventory entry under the new SKU (no action changes an entry's SKU), key included, then deletes the old one. */
async function moveInventory(api: Api, entry: Res & Obj, next: string, existing: (Res & Obj) | undefined): Promise<void> {
  if (existing) {
    // A restart: the new entry exists already. Delete the old one; give the key to the new one if it has none.
    await api.remove('inventory', entry);
    if (entry.key && !existing.key) await api.update('inventory', existing, [{ action: 'setKey', key: entry.key }]);
    return;
  }
  let old: Res = entry;
  if (entry.key) old = await api.update('inventory', old, [{ action: 'setKey' }]);
  try {
    await api.create('inventory', inventoryDraft(entry, next));
  } catch (e) {
    if (entry.key) await api.update('inventory', old, [{ action: 'setKey', key: entry.key }]);
    throw e;
  }
  await api.remove('inventory', old);
}

/** Re-creates a standalone price under the new SKU (its SKU cannot change either), key included, then deletes the old one. */
async function movePrice(root: Root, price: Obj, next: string): Promise<void> {
  const prices = root.standalonePrices();
  let old = { id: String(price.id), version: Number(price.version) };
  if (price.key) old = (await prices.withId({ ID: old.id }).post({ body: { version: old.version, actions: [{ action: 'setKey' }] } }).execute()).body;
  try {
    await prices.post({ body: standalonePriceDraft(price, next) as never }).execute();
  } catch (e) {
    if (price.key) await prices.withId({ ID: old.id }).post({ body: { version: old.version, actions: [{ action: 'setKey', key: String(price.key) }] } }).execute();
    throw e;
  }
  await prices.withId({ ID: old.id }).delete({ queryArgs: { version: old.version } }).execute();
}

export interface MigrationResult { plan: SkuPlan; counts: Record<string, number>; warnings: string[] }

export async function migrateSkus(o: { api: Api; root: Root; run: Runner; pause?: () => Promise<void> }): Promise<MigrationResult> {
  const { api, root, run } = o;
  const pause = o.pause ?? (() => Promise.resolve());
  const counts: Record<string, number> = { variants: 0, inventory: 0, standalonePrices: 0, selectionAssignments: 0, cartDiscounts: 0, productDiscounts: 0 };
  const warnings: string[] = [];

  // 1. The plan, from every variant.
  const products = await api.list('products');
  const refsByProduct = new Map(products.map((p) => [p.id, variantRefs(p)]));
  const plan = planSkus([...refsByProduct.values()].flat());
  if (plan.conflicts.length) throw new Error(`Refusing to migrate, SKUs would collide:\n  ${plan.conflicts.join('\n  ')}`);
  run.note(`${plan.map.size} SKUs change (of ${plan.finalSkus.size}).`);

  // 2. Per product: first the inventory entries and standalone prices of its SKUs (the platform refuses `setSku` while an inventory
  //    entry still names the old SKU; an entry may name a SKU no variant has yet), then the variants' `setSku`.
  const inventory = (await api.list('inventory')) as (Res & Obj)[];
  const bySkuChannel = new Map(inventory.map((e) => [`${String(e.sku)}|${channelId(e)}`, e]));
  const inventoryBySku = groupBySku(inventory.filter(hasDash));
  const prices = await pageAll(async (offset) => (await root.standalonePrices().get({ queryArgs: { limit: PAGE, offset, sort: 'id asc' } }).execute()).body as never);
  const pricesBySku = groupBySku(prices.filter(hasDash));
  const moved = new Set<string>();

  const moveDependents = async (oldSku: string, next: string) => {
    if (moved.has(oldSku)) return;
    moved.add(oldSku);
    for (const entry of inventoryBySku.get(oldSku) ?? []) {
      counts.inventory! += 1;
      await run.act(`move inventory ${oldSku} -> ${next}${entry.supplyChannel ? ' (channel)' : ''}`, () =>
        moveInventory(api, entry as Res & Obj, next, bySkuChannel.get(`${next}|${channelId(entry)}`) as (Res & Obj) | undefined));
      await pause();
    }
    for (const price of pricesBySku.get(oldSku) ?? []) {
      counts.standalonePrices! += 1;
      if (price.staged) warnings.push(`standalone price ${String(price.key ?? price.id)} has staged changes; they are not carried over`);
      await run.act(`move standalone price ${String(price.key ?? price.id)} ${oldSku} -> ${next}`, () => movePrice(root, price, next));
      await pause();
    }
  };

  for (const p of products) {
    const refs = refsByProduct.get(p.id) ?? [];
    const actions = planVariantActions({ variants: refs }, plan.map);
    if (!actions.length) continue;
    for (const a of actions) {
      const ref = refs.find((r) => r.variantId === a.variantId && plan.map.get(r.sku ?? '') === a.sku);
      if (ref?.sku) await moveDependents(ref.sku, String(a.sku));
    }
    counts.variants! += actions.length;
    await run.act(`set ${actions.length} SKU(s) on product ${p.key ?? p.id}`, async () => {
      // Read again: the product's version may have moved while its stock was moved.
      const fresh = (await api.getById('products', p.id)) ?? p;
      return api.update('products', fresh, actions);
    });
    await pause();
  }

  // 3. A restart: entries and prices whose variant already has the new SKU (the run stopped between the two steps).
  for (const oldSku of new Set([...inventoryBySku.keys(), ...pricesBySku.keys()])) {
    const next = targetSku(oldSku, plan);
    if (next) await moveDependents(oldSku, next);
  }

  // 4. Product selections: variant selections and exclusions list SKUs.
  for (const selection of await api.list('product-selections')) {
    const assigned = await pageAll(async (offset) => (await root.productSelections().withId({ ID: selection.id }).products().get({ queryArgs: { limit: PAGE, offset } }).execute()).body as never);
    const actions: Obj[] = [];
    for (const a of assigned) {
      const product = { typeId: 'product', id: (a.product as { id: string }).id };
      const sel = a.variantSelection as { type: string; skus: string[] } | undefined;
      const exc = a.variantExclusion as { skus: string[] } | undefined;
      const selSkus = remapSkus(sel?.skus, plan);
      const excSkus = remapSkus(exc?.skus, plan);
      if (sel && selSkus) actions.push({ action: 'setVariantSelection', product, variantSelection: { type: sel.type, skus: selSkus } });
      if (excSkus) actions.push({ action: 'setVariantExclusion', product, variantExclusion: { skus: excSkus } });
    }
    if (!actions.length) continue;
    counts.selectionAssignments! += actions.length;
    await run.act(`update ${actions.length} variant selection(s) in product selection ${selection.key ?? selection.id}`, () => api.update('product-selections', selection, actions));
    await pause();
  }

  // 5. Discount predicates that name a SKU.
  for (const d of await api.list('cart-discounts')) {
    const actions: Obj[] = [];
    const cartPredicate = remapPredicate(d.cartPredicate as string | undefined, plan);
    if (cartPredicate) actions.push({ action: 'changeCartPredicate', cartPredicate });
    const target = d.target as (Obj & { predicate?: string; triggerPattern?: Obj[] }) | undefined;
    const targetPredicate = remapPredicate(target?.predicate, plan);
    if (target && targetPredicate) actions.push({ action: 'changeTarget', target: { ...target, predicate: targetPredicate } });
    if (!actions.length) continue;
    counts.cartDiscounts! += 1;
    await run.act(`update SKU predicate(s) of cart discount ${d.key ?? d.id}`, () => api.update('cart-discounts', d, actions));
    await pause();
  }
  for (const d of await api.list('product-discounts')) {
    const predicate = remapPredicate(d.predicate as string | undefined, plan);
    if (!predicate) continue;
    counts.productDiscounts! += 1;
    await run.act(`update SKU predicate of product discount ${d.key ?? d.id}`, () => api.update('product-discounts', d, [{ action: 'changePredicate', predicate }]));
    await pause();
  }

  // 6. Not migrated: report what might still name an old SKU.
  const tailoring = (await root.productTailoring().get({ queryArgs: { limit: 1 } }).execute()).body;
  if ((tailoring.total ?? tailoring.results.length) > 0) warnings.push(`${tailoring.total ?? tailoring.results.length} product tailoring record(s) exist; check their variants by hand`);
  return { plan, counts, warnings };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { env } = loadEnv();
  if (!args.dryRun && args.confirm !== env.projectKey) throw new Error(`--confirm must equal the project key "${env.projectKey}" (or use --dry-run)`);
  const root = await connectRoot(env);
  const run = new Runner(args.dryRun);
  const { plan, counts, warnings } = await migrateSkus({ api: sdkApi(root), root, run, pause: () => sleep(50) });
  writeFileSync(MAP_FILE, `${JSON.stringify(Object.fromEntries(plan.map), null, 2)}\n`);
  console.log(`\n${args.dryRun ? 'would change' : 'changed'}: ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  for (const w of warnings) console.log(`warning: ${w}`);
  console.log(`old -> new SKU map written to ${MAP_FILE}`);
  console.log('Not changed: orders, line items of existing carts, variant keys and inventory keys. Re-running `npm run seed` restores the old SKUs.');
}

if (isMainModule(import.meta.url)) main().catch(fail);
