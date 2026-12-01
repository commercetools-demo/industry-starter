import 'server-only';
import type { BrandSlug } from '@/lib/brands';
import { withCatalogToken } from '@/lib/cil/catalog-session';
import { mapCilFacets } from '@/lib/cil/catalog/facets';
import { mapCilProductSummary } from '@/lib/cil/catalog/product-summary';
import { buildCilSearchVariables } from '@/lib/cil/catalog/search-variables';
import { CilSkip } from '@/lib/cil/errors';
import { CilSearchProductsDocument } from '@/lib/cil/__generated__/graphql';
import { cilQuery } from '@/lib/cil/graphql';
import type { SummaryContext } from '@/lib/mappers/product-summary';
import { PAGE_SIZE, type RawFacet } from '@/lib/search/build';
import type { ListingParams, ListingScope } from '@/lib/search/params';
import type { ProductSummary } from '@/lib/types';

export interface CilListingInput {
  brand: BrandSlug;
  scope: ListingScope;
  categorySlug?: string;
  params: ListingParams;
  summaryCtx: SummaryContext & { categoryIdByKey: Record<string, string> };
  /** A chosen collection store needs per-channel stock on the card, which CIL does not give: the lib/ct path serves it. */
  storeChannelId?: string;
  withFacets: boolean;
  /** Count only: no cards. */
  countOnly?: boolean;
  /** Keep at most this many cards of the page (the related strips). */
  limit?: number;
}

export interface CilListing {
  total: number;
  items: ProductSummary[];
  facets: RawFacet[];
  page: number;
  pageCount: number;
  redirectToPage?: number;
}

/** X2-06: one page of the listing from CIL `search`. Throws CilSkip when the request is outside what CIL serves (the caller falls back). */
export async function searchListingViaCil(input: CilListingInput): Promise<CilListing> {
  if (input.storeChannelId) throw new CilSkip('unsupported_input');
  const built = buildCilSearchVariables(input.params, { scope: input.scope, categorySlug: input.categorySlug });
  if (built.skip) throw new CilSkip(built.skip);
  const { locale, currency, country } = input.summaryCtx;
  const variables = input.countOnly ? { ...built.variables, first: 0 } : built.variables;
  const data = await withCatalogToken(input.brand, { locale, currency, country }, (token) =>
    cilQuery(CilSearchProductsDocument, variables, { token }),
  );
  const total = data.search.totalCount;
  const page = input.params.page;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const facets = input.withFacets ? mapCilFacets(data.search.facets ?? []) : [];
  if (input.countOnly) return { total, items: [], facets, page, pageCount };
  if (total > 0 && page > pageCount) return { total, items: [], facets, page, pageCount, redirectToPage: pageCount };
  const items = data.search.nodes.slice((page - 1) * PAGE_SIZE, input.limit === undefined ? undefined : (page - 1) * PAGE_SIZE + input.limit).map((n) => mapCilProductSummary(n, input.summaryCtx));
  return { total, items, facets, page, pageCount };
}
