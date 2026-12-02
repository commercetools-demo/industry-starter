import 'server-only';
import { CilCollectionStoresDocument, CilStoreStockDocument } from '@/lib/cil/__generated__/graphql';
import { withCatalogToken } from '@/lib/cil/catalog-session';
import { CilError } from '@/lib/cil/errors';
import { cilQuery } from '@/lib/cil/graphql';
import { fromMalvaStockEntry } from '@/lib/cil/mappers/stock';
import { getBrandChannelIds } from '@/lib/ct/channels';
import { assertValidSku } from '@/lib/ct/inventory';
import { cachedPublic } from '@/lib/ct/public-cache';
import { mapChannels } from '@/lib/mappers/channel';
import { toInventoryDetail, toSkuAvailability, type StockRow } from '@/lib/mappers/inventory';

import type { InventoryDetail, SkuAvailability, Store } from '@/lib/types';

type Channel = Parameters<typeof mapChannels>[0][number];

/** Stores and stock are public and not market-bound: one anonymous US session serves every caller. */
const MARKET = { locale: 'en-US', currency: 'USD', country: 'US' };
const CHUNK = 50;

async function fetchStores(country: string, locale: string): Promise<Store[]> {
  const data = await withCatalogToken('all', MARKET, (token) => cilQuery(CilCollectionStoresDocument, { country }, { token }));
  let channels: Channel[];
  try {
    channels = data.collectionStores.map((r) => JSON.parse(r.json) as Channel);
  } catch {
    throw new CilError('graphql');
  }
  return mapChannels(channels, locale).filter((s) => s.country === country);
}

/** D2: same kind and TTL as getStoresForCountry; the key parts carry a `cil-` prefix so the two caches never mix. */
const cachedStores: (country: string, locale: string) => Promise<Store[]> = cachedPublic('channels', ['cil-store-channels'], fetchStores);

export const getStoresForCountryViaCil = (country: string, locale: string): Promise<Store[]> => cachedStores(country, locale);

async function stockRows(skus: string[]): Promise<StockRow[]> {
  const unique = [...new Set(skus.map(assertValidSku))];
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += CHUNK) chunks.push(unique.slice(i, i + CHUNK));
  const parts = await Promise.all(chunks.map((c) => withCatalogToken('all', MARKET, (token) => cilQuery(CilStoreStockDocument, { skus: c }, { token }))));
  return parts.flatMap((p) => p.storeStock.map(fromMalvaStockEntry));
}

/** Not cached: availability and the product page stock must be current. */
export async function getStoreAvailabilityViaCil(sku: string, stores: Pick<Store, 'id' | 'key'>[]): Promise<SkuAvailability> {
  return toSkuAvailability(sku, await stockRows([sku]), stores);
}

export async function getInventoryDetailViaCil(skus: string[]): Promise<Record<string, InventoryDetail>> {
  if (skus.length === 0) return {};
  const [rows, brandChannels] = await Promise.all([stockRows(skus), getBrandChannelIds().catch((): Record<string, string> => ({}))]);
  return toInventoryDetail(rows, brandChannels);
}
