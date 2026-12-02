import 'server-only';
import { cache } from 'react';
import { BRANDS, DEFAULT_BRAND, brandOf } from '@/lib/brands';
import { getProductProjectionViaCil } from '@/lib/cil/catalog/product';
import { CilSkip } from '@/lib/cil/errors';
import { withCilFallback } from '@/lib/cil/fallback';
import { findCategory, idByKey } from '@/lib/category-tree';
import { getAttributeLabels } from '@/lib/ct/attribute-labels';
import { getCategoryTree } from '@/lib/ct/categories';
import { isInBrandSelection } from '@/lib/ct/product-selections';
import { getRecurrencePoliciesViaCil } from '@/lib/cil/subscriptions';
import { getInventoryDetailViaCil } from '@/lib/cil/stores';
import { getInventoryDetail } from '@/lib/ct/inventory';
import { getModifierOptions } from '@/lib/ct/drink-modifiers';
import { getBundleView } from '@/lib/ct/preset-bundles';
import { getProductBySku, getRecurrencePolicies } from '@/lib/ct/product-detail';
import { getFreeShippingThreshold } from '@/lib/ct/shipping';
import { mapProductDetail } from '@/lib/mappers/product-detail';
import { shapeOf } from '@/lib/product/variant-config';
import { RETURN_DAYS } from '@/lib/shop-config';
import type { Category, InventoryDetail, ProductPageData } from '@/lib/types';
import { marketForLocale } from '@/lib/utils';

export type { ProductPageData };

const logFailure = (event: string) => (e: unknown) => {
  console.error(JSON.stringify({ event, status: (e as { statusCode?: number })?.statusCode }));
};

async function load(sku: string, locale: string, brand: string): Promise<ProductPageData | null> {
  const brandSlug = brandOf(brand).slug;
  const market = marketForLocale(locale);
  const ctx = { locale, country: market.country, currency: market.currency };
  const projection = await withCilFallback(
    'catalog',
    async () => {
      // Category ids come from the tree by key; a tree failure means this page cannot be built from CIL alone.
      const tree = await getCategoryTree(locale, brandSlug).catch(() => {
        throw new CilSkip('unsupported_input');
      });
      return getProductProjectionViaCil(sku, ctx, brandSlug, idByKey(tree));
    },
    async () => {
      const found = await getProductBySku(sku, ctx);
      // A product of another brand does not exist on this brand's URL.
      return found && (await isInBrandSelection(found.id, brandSlug)) ? found : null;
    },
  );
  if (!projection) return null;

  // Workstream V: a preset bundle reads its bundle view and no recurrence policies (it is not subscribable).
  const isBundle = shapeOf(projection.productType?.obj?.key) === 'presetBundle';
  // Ready-made coffee: the modifiers its configuration offers (milks, coffees).
  const isReadyDrink = shapeOf(projection.productType?.obj?.key) === 'readyDrink';
  const skus = [projection.masterVariant, ...projection.variants].map((v) => v.sku).filter((s): s is string => Boolean(s));
  const [labels, tree, inventory, policies, threshold, bundle, modifiers] = await Promise.all([
    getAttributeLabels(locale).catch((e: unknown) => {
      logFailure('pdp_labels_failed')(e);
      return {};
    }),
    getCategoryTree(locale, brandSlug).catch((e: unknown) => {
      logFailure('pdp_categories_failed')(e);
      return [] as Category[];
    }),
    withCilFallback('stores', () => getInventoryDetailViaCil(skus), () => getInventoryDetail(skus)).catch((e: unknown): null => {
      logFailure('pdp_inventory_failed')(e);
      return null;
    }),
    isBundle ? Promise.resolve(null) : withCilFallback('subscriptions', () => getRecurrencePoliciesViaCil(locale), () => getRecurrencePolicies(locale)).catch((e: unknown): null => {
      logFailure('pdp_policies_failed')(e);
      return null;
    }),
    getFreeShippingThreshold(market.country, market.currency).catch((e: unknown): null => {
      logFailure('pdp_threshold_failed')(e);
      return null;
    }),
    isBundle
      ? getBundleView(sku, projection, ctx).catch((e: unknown): null => {
        logFailure('pdp_bundle_failed')(e);
        return null;
      })
      : Promise.resolve(null),
    isReadyDrink
      ? getModifierOptions(projection, locale).catch((e: unknown): null => {
        logFailure('pdp_modifiers_failed')(e);
        return null;
      })
      : Promise.resolve(null),
  ]);

  const product = mapProductDetail(projection, {
    ...ctx,
    labels,
    tree,
    inventory: inventory ?? ({} as Record<string, InventoryDetail>),
    policyIds: policies ? new Set(policies.map((p) => p.id)) : null,
  });
  const slugOf = (key: string) => findCategory(tree, (c) => c.key === key)?.slug;
  const original = slugOf('mcf-cat-pods-original');
  const vertuo = slugOf('mcf-cat-pods-vertuo');
  return {
    product,
    guideLinks: { ...(original ? { original } : {}), ...(vertuo ? { vertuo } : {}) },
    policies: product.subscribable && product.shape !== 'machine' ? (policies ?? []) : [],
    inventoryFailed: inventory === null,
    freeShippingThreshold: threshold,
    returnDays: RETURN_DAYS,
    collection: market.collection && BRANDS[brandSlug].pickup,
    brand: brandSlug,
    country: market.country,
    currency: market.currency,
    ...(isBundle ? { bundle } : {}),
    ...(isReadyDrink ? { modifiers } : {}),
  };
}

/**
 * Everything the product page needs for one SKU and locale, or null when the SKU is unknown (the page then answers 404).
 * Wrapped in React `cache()` so `generateMetadata` and the page share one load with the same locale, currency and
 * country (skill rule: matching context). Exported for K, M, N and O.
 */
export const loadProductPage: (sku: string, locale: string, brand?: string) => Promise<ProductPageData | null> = (sku, locale, brand = DEFAULT_BRAND) => cachedLoad(sku, locale, brand);
const cachedLoad = cache(load);
