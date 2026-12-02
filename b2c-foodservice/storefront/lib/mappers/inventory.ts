// X6-01: the pure stock rules, shared by the lib/ct path (inventory entries) and the CIL path (extension stock entries).
import type { InventoryEntry } from '@commercetools/platform-sdk';
import { availabilityState } from '@/lib/availability';
import { LOW_STOCK_THRESHOLD } from '@/lib/shop-config';
import type { InventoryDetail, SkuAvailability, Store } from '@/lib/types';

/** One inventory entry in the shape both paths build. `channelId` is null for the online entry (no supply channel). */
export interface StockRow {
  sku: string;
  channelId: string | null;
  availableQuantity: number;
  restockableInDays?: number;
  expectedDelivery?: string;
  minCartQuantity?: number;
  maxCartQuantity?: number;
}

export function rowsFromEntries(entries: InventoryEntry[]): StockRow[] {
  return entries.map((e) => ({
    sku: e.sku,
    channelId: e.supplyChannel?.id ?? null,
    availableQuantity: e.availableQuantity,
    ...(e.restockableInDays !== undefined ? { restockableInDays: e.restockableInDays } : {}),
    ...(e.expectedDelivery ? { expectedDelivery: e.expectedDelivery } : {}),
    ...(e.minCartQuantity !== undefined ? { minCartQuantity: e.minCartQuantity } : {}),
    ...(e.maxCartQuantity !== undefined ? { maxCartQuantity: e.maxCartQuantity } : {}),
  }));
}

/** The online entry has no channel; a SKU stocked only in a non-store channel (a brand warehouse) ships from that entry. */
export function toSkuAvailability(sku: string, rows: StockRow[], stores: Pick<Store, 'id' | 'key'>[]): SkuAvailability {
  const storeIds = new Set(stores.map((s) => s.id));
  const online = rows.find((e) => e.channelId === null) ?? rows.find((e) => e.channelId !== null && !storeIds.has(e.channelId));
  const quantityByChannel = new Map<string, number>();
  for (const e of rows) {
    if (e.channelId !== null) quantityByChannel.set(e.channelId, e.availableQuantity);
  }
  return {
    sku,
    ship: availabilityState(online?.availableQuantity ?? 0, LOW_STOCK_THRESHOLD),
    stores: stores.map((s) => {
      const quantity = quantityByChannel.get(s.id) ?? 0;
      return { storeKey: s.key, quantity, state: availabilityState(quantity, LOW_STOCK_THRESHOLD) };
    }),
  };
}

/** Per SKU the online entry with its restock and cart quantity fields, and the quantity per store channel id. A brand's channel counts as online stock. */
export function toInventoryDetail(rows: StockRow[], brandChannels: Record<string, string>): Record<string, InventoryDetail> {
  const out: Record<string, InventoryDetail> = {};
  for (const e of rows) {
    const entry = (out[e.sku] ??= { online: 0, stores: {} });
    if (e.channelId !== null && !brandChannels[e.channelId]) {
      entry.stores[e.channelId] = e.availableQuantity;
    } else {
      entry.online = e.availableQuantity;
      if (e.restockableInDays !== undefined) entry.restockableInDays = e.restockableInDays;
      if (e.expectedDelivery) entry.expectedDelivery = e.expectedDelivery;
      if (e.minCartQuantity !== undefined) entry.minQty = e.minCartQuantity;
      if (e.maxCartQuantity !== undefined) entry.maxQty = e.maxCartQuantity;
    }
  }
  return out;
}
