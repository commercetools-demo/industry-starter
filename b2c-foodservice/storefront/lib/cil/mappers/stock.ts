// X6-02: one extension stock entry to the shared stock row. Pure.
import type { StockRow } from '@/lib/mappers/inventory';

export interface MalvaStockEntry {
  sku: string;
  channelId?: string | null;
  availableQuantity: number;
  restockableInDays?: number | null;
  expectedDelivery?: string | null;
  minCartQuantity?: number | null;
  maxCartQuantity?: number | null;
}

/** `channelId: null` is the online entry. */
export function fromMalvaStockEntry(e: MalvaStockEntry): StockRow {
  return {
    sku: e.sku,
    channelId: e.channelId ?? null,
    availableQuantity: e.availableQuantity,
    ...(e.restockableInDays != null ? { restockableInDays: e.restockableInDays } : {}),
    ...(e.expectedDelivery ? { expectedDelivery: e.expectedDelivery } : {}),
    ...(e.minCartQuantity != null ? { minCartQuantity: e.minCartQuantity } : {}),
    ...(e.maxCartQuantity != null ? { maxCartQuantity: e.maxCartQuantity } : {}),
  };
}
