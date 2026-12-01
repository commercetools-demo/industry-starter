// X2-03 (D3): listing parameters to CIL `search` variables. Pure: no server imports, so it can run anywhere.
// Measured in X2-00 (plans/evidence/X2/e13*): `first` is 0..100; the attribute code is `variants.attributes.<name>`;
// `categorySlug` includes subcategories; CIL lists products that have no price in the market unless `priceMin: 0` is sent.
import type { FallbackReason } from '@/lib/cil/errors';
import { FACET_BY_NAME, type FacetDef } from '@/lib/search/facet-config';
import { PAGE_SIZE } from '@/lib/search/build';
import type { ListingParams, ListingScope } from '@/lib/search/params';

/** The largest `first` CIL accepts (101 is BAD_USER_INPUT). */
export const MAX_FIRST = 100;

export interface CilSearchVariables {
  first: number;
  query?: string;
  filter: {
    categorySlug?: string;
    /** Always 0: drops products without a price in the session's market, like Product Search's market clause. */
    priceMin: number;
    attributes?: { code: string; values: string[] }[];
  };
  sort: { field: 'RELEVANCE' | 'PRICE' | 'NAME' | 'NEWEST'; direction?: 'ASC' | 'DESC' };
}

export interface CilSearchInput {
  scope: ListingScope;
  /** URL slug of the category for `/category/<slug>`. */
  categorySlug?: string;
}

export type CilSearchBuild = { variables: CilSearchVariables; skip?: undefined } | { variables?: undefined; skip: FallbackReason };

const ATTRIBUTE_PREFIX = 'variants.attributes.';
const PLAIN_TYPES = new Set(['enum', 'text', 'boolean', 'set_enum']);

/** The CIL attribute name of a facet that is a plain attribute (system, roast, brew, origin, decaf, organic, fairtrade, colour); undefined for any other facet. */
export function plainAttributeOf(def: FacetDef): string | undefined {
  if (!def.field.startsWith(ATTRIBUTE_PREFIX) || !def.fieldType || !PLAIN_TYPES.has(def.fieldType)) return undefined;
  const rest = def.field.slice(ATTRIBUTE_PREFIX.length).replace(/\.key$/, '');
  return /^[A-Za-z][A-Za-z0-9]*$/.test(rest) ? rest : undefined;
}

export function buildCilSearchVariables(params: ListingParams, input: CilSearchInput): CilSearchBuild {
  if (params.avail) return { skip: 'unsupported_filter' };

  const attributes: { code: string; values: string[] }[] = [];
  for (const [name, values] of Object.entries(params.facets)) {
    if (values.length === 0) continue;
    const def = FACET_BY_NAME[name];
    const attr = def ? plainAttributeOf(def) : undefined;
    if (!attr) return { skip: 'unsupported_filter' };
    attributes.push({ code: `${ATTRIBUTE_PREFIX}${attr}`, values });
  }

  let sort: CilSearchVariables['sort'];
  switch (params.sort) {
    case 'price-asc': sort = { field: 'PRICE', direction: 'ASC' }; break;
    case 'price-desc': sort = { field: 'PRICE', direction: 'DESC' }; break;
    case 'relevance': sort = params.q ? { field: 'RELEVANCE' } : { field: 'NEWEST' }; break;
    case 'featured': sort = { field: 'NEWEST' }; break;
    default: return { skip: 'unsupported_filter' };
  }

  if (input.scope === 'category' && !input.categorySlug) return { skip: 'unsupported_filter' };
  const first = params.page * PAGE_SIZE;
  if (first > MAX_FIRST) return { skip: 'beyond_max_first' };

  return {
    variables: {
      first,
      ...(params.q ? { query: params.q } : {}),
      filter: {
        ...(input.scope === 'category' ? { categorySlug: input.categorySlug } : {}),
        priceMin: 0,
        ...(attributes.length ? { attributes } : {}),
      },
      sort,
    },
  };
}
