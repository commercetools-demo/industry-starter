// X2-02 spike: what do `attributes.raw` and `variants.attributes.raw` look like (enum values, sets, booleans)? Prints a few products only.
import { GQL, rest } from './lib.mjs';
const US = { locale: 'en-US', currency: 'USD', country: 'US' };
const a = await rest('POST', '/session', { grant_type: 'anonymous', ...US });
const s = await rest('PUT', '/session/scope', { storeKey: 'mcf-brand-malva-coffee' }, a.json.token);
const q = `{ search(first: 100){ nodes{ slug attributes{ __typename productTypeKey raw } attributeLabels{ name label } defaultVariant{ sku attributes{ __typename raw } } variants{ attributes{ raw } } categories{ id key } } } }`;
const res = await (await fetch(GQL, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${s.json.token}` }, body: JSON.stringify({ query: q }) })).json();
if (res.errors) { console.log('errors', JSON.stringify(res.errors).slice(0, 400)); process.exit(1); }
const seen = new Set();
for (const n of res.data.search.nodes) {
  const t = n.attributes?.__typename;
  if (seen.has(t)) continue;
  seen.add(t);
  console.log(`\n# ${n.slug} (${t}, ${n.attributes?.productTypeKey})`);
  console.log('product raw:', String(JSON.stringify(n.attributes?.raw)).slice(0, 500));
  console.log('default variant raw:', String(JSON.stringify(n.defaultVariant?.attributes?.raw)).slice(0, 300), '| variant type', n.defaultVariant?.attributes?.__typename);
  console.log('labels sample:', JSON.stringify(n.attributeLabels?.slice(0, 4)), '| categories', JSON.stringify(n.categories?.slice(0, 2)));
}
console.log('\nattributes typenames seen:', [...seen].join(', '));
