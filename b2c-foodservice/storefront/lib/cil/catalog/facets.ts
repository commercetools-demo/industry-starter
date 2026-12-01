// X2-05 (Q-X-17 c): CIL search facets to the raw facet shape the sidebar builder reads. Pure.
// CIL returns plain attributes only (system, roast, brew, origin, decaf, organic, fairtrade, colour). The category, price, rating,
// collection and intensity groups get no buckets, so `buildFacetGroups` drops them (a group with no count and no selection is dropped).
import { plainAttributeOf } from '@/lib/cil/catalog/search-variables';
import type { RawFacet } from '@/lib/search/build';
import { FACETS } from '@/lib/search/facet-config';

export interface CilFacetLike {
  code: string;
  options: { value: string; count: number }[];
}

const PREFIX = 'variants.attributes.';

export function mapCilFacets(facets: CilFacetLike[]): RawFacet[] {
  const nameByAttribute = new Map<string, string>();
  for (const def of FACETS) {
    const attr = plainAttributeOf(def);
    if (attr) nameByAttribute.set(attr, def.name);
  }
  const out: RawFacet[] = [];
  for (const f of facets) {
    if (!f.code.startsWith(PREFIX)) continue;
    const name = nameByAttribute.get(f.code.slice(PREFIX.length));
    if (!name) continue;
    out.push({ name, buckets: f.options.map((o) => ({ key: o.value, count: o.count })) });
  }
  return out;
}
