import { describe, expect, it } from 'vitest';
import { buildCilSearchVariables, MAX_FIRST, plainAttributeOf } from '@/lib/cil/catalog/search-variables';
import { FACETS } from '@/lib/search/facet-config';
import { parseListingParams, type ListingScope } from '@/lib/search/params';

const build = (sp: Record<string, string>, scope: ListingScope = 'shop', categorySlug?: string) =>
  buildCilSearchVariables(parseListingParams(sp, scope), { scope, categorySlug });

describe('buildCilSearchVariables', () => {
  it('the shop scope has no category and always sends priceMin 0', () => {
    expect(build({}).variables).toEqual({ first: 24, filter: { priceMin: 0 }, sort: { field: 'NEWEST' } });
  });
  it('a category page filters by the category slug', () => {
    expect(build({}, 'category', 'pods').variables?.filter).toEqual({ categorySlug: 'pods', priceMin: 0 });
  });
  it('a category scope without a slug skips with unsupported_filter', () => {
    expect(build({}, 'category').skip).toBe('unsupported_filter');
  });
  it('a search page sends the query and sorts by relevance', () => {
    const v = build({ q: 'espresso' }, 'search').variables;
    expect(v).toMatchObject({ query: 'espresso', sort: { field: 'RELEVANCE' } });
  });
  it('a plain attribute facet becomes an attribute filter with the variants.attributes code', () => {
    expect(build({ f_roast: 'light,dark' }).variables?.filter.attributes).toEqual([{ code: 'variants.attributes.roast', values: ['light', 'dark'] }]);
  });
  it('a boolean and a set_enum facet map to their attribute names', () => {
    const a = build({ f_decaf: 'true', f_brew: 'espresso' }).variables?.filter.attributes ?? [];
    expect(a).toContainEqual({ code: 'variants.attributes.decaf', values: ['true'] });
    expect(a).toContainEqual({ code: 'variants.attributes.brewMethods', values: ['espresso'] });
  });
  it('facets that are not plain attributes skip with unsupported_filter', () => {
    for (const q of [{ f_price: 'p1' }, { f_rating: '4.5' }, { f_collection: 'new' }, { f_intensity: '5' }] as Record<string, string>[]) {
      expect(build(q).skip, JSON.stringify(q)).toBe('unsupported_filter');
    }
  });
  it('avail=1 skips with unsupported_filter', () => {
    expect(build({ avail: '1' }).skip).toBe('unsupported_filter');
  });
  it('price sorts map to PRICE with a direction', () => {
    expect(build({ sort: 'price-asc' }).variables?.sort).toEqual({ field: 'PRICE', direction: 'ASC' });
    expect(build({ sort: 'price-desc' }).variables?.sort).toEqual({ field: 'PRICE', direction: 'DESC' });
  });
  it('the rating sort has no CIL equivalent and skips with unsupported_filter', () => {
    expect(build({ sort: 'rating' }).skip).toBe('unsupported_filter');
  });
  it('page 2 asks for first 48', () => {
    expect(build({ page: '2' }).variables?.first).toBe(48);
  });
  it('page 4 asks for first 96, the last page that fits', () => {
    expect(build({ page: '4' }).variables?.first).toBe(96);
  });
  it('page 5 with PAGE_SIZE 24 and MAX_FIRST 100 skips with beyond_max_first', () => {
    expect(MAX_FIRST).toBe(100);
    expect(build({ page: '5' }).skip).toBe('beyond_max_first');
  });
  it('every plain facet maps to a code and every other facet to none', () => {
    const plain = FACETS.filter((d) => plainAttributeOf(d)).map((d) => d.name).sort();
    expect(plain).toEqual(['brew', 'colour', 'decaf', 'fairtrade', 'organic', 'origin', 'roast', 'system']);
  });
});
