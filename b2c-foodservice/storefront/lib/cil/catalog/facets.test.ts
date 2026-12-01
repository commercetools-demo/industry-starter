import { describe, expect, it } from 'vitest';
import { mapCilFacets } from '@/lib/cil/catalog/facets';
import { buildFacetGroups } from '@/lib/search/facets';
import { parseListingParams } from '@/lib/search/params';

const facets = [
  { code: 'variants.attributes.roast', options: [{ value: 'light', count: 3 }, { value: 'medium', count: 0 }] },
  { code: 'variants.attributes.unknownThing', options: [{ value: 'x', count: 9 }] },
  { code: 'categories', options: [{ value: 'c', count: 5 }] },
];

describe('mapCilFacets', () => {
  it('keeps plain attribute facets under the facet name and drops everything else', () => {
    const raw = mapCilFacets(facets);
    expect(raw).toEqual([{ name: 'roast', buckets: [{ key: 'light', count: 3 }, { key: 'medium', count: 0 }] }]);
  });
  it('the sidebar shows only the groups CIL can fill', () => {
    const groups = buildFacetGroups(mapCilFacets(facets), parseListingParams({}, 'shop'), {
      root: null, attributeLabels: { roast: { light: 'Light' } }, tree: [],
      groupLabel: (f) => f, valueLabel: (_f, v) => v,
    });
    expect(groups.map((g) => g.name)).toEqual(['roast']);
    expect(groups[0]!.options.find((o) => o.value === 'light')?.label).toBe('Light');
  });
});
