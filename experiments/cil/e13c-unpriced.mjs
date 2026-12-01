// X2-00 follow-up: products without a price in the market. Prints slugs and counts only.
import { GQL, rest } from './lib.mjs';
const CA = { locale: 'en-CA', currency: 'CAD', country: 'CA' };
const a = await rest('POST', '/session', { grant_type: 'anonymous', ...CA });
const s = await rest('PUT', '/session/scope', { storeKey: 'mcf-brand-malva-coffee' }, a.json.token);
const run = async (filter) => {
  const res = await fetch(GQL, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${s.json.token}` },
    body: JSON.stringify({ query: 'query($f:ProductFilter){ search(first:100, filter:$f){ totalCount nodes{ slug price{ amount } priceBeforeDiscount{ amount } defaultVariant{ sku price{ amount } } variants{ sku price{ amount } } } } }', variables: { f: filter } }) });
  return (await res.json());
};
const base = await run(undefined);
const nodes = base.data.search.nodes;
console.log('no filter totalCount', base.data.search.totalCount);
const unpriced = nodes.filter((n) => !n.price || Number(n.price.amount) === 0);
console.log('nodes with null/zero price:', unpriced.length, JSON.stringify(unpriced.map((n) => ({ slug: n.slug, price: n.price, dv: n.defaultVariant?.price, variants: n.variants?.length, anyVariantPrice: n.variants?.some((v) => v.price && Number(v.price.amount) > 0) })).slice(0, 6)));
const f = await run({ priceMin: 0 });
console.log('priceMin 0 totalCount', f.data?.search?.totalCount, f.errors ? JSON.stringify(f.errors[0].message).slice(0, 120) : '');
const g = await run({ priceMin: 0.01 });
console.log('priceMin 0.01 totalCount', g.data?.search?.totalCount, g.errors ? JSON.stringify(g.errors[0].message).slice(0, 120) : '');
