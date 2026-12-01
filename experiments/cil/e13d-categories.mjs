// X2-00 follow-up: categorySlug includes subcategories? Is the category list brand-scoped? Counts and slugs only.
import { readFileSync } from 'node:fs';
import { GQL, rest } from './lib.mjs';
const env = Object.fromEntries(readFileSync(new URL('../../../../../b2c-foodservice/storefront/.env.local', import.meta.url), 'utf8')
  .split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.split('=')[0], l.slice(l.indexOf('=') + 1).replace(/^["']|["']$/g, '')]));
const US = { locale: 'en-US', currency: 'USD', country: 'US' };
const tok = (await (await fetch(`${env.CTP_AUTH_URL}/oauth/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${Buffer.from(`${env.CTP_CLIENT_ID}:${env.CTP_CLIENT_SECRET}`).toString('base64')}` }, body: 'grant_type=client_credentials' })).json()).access_token;
const ct = async (path, init) => (await fetch(`${env.CTP_API_URL}/${env.CTP_PROJECT_KEY}${path}`, { ...init, headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' } })).json();
const gql = async (token, query, variables) => (await (await fetch(GQL, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ query, variables }) })).json());
const a = await rest('POST', '/session', { grant_type: 'anonymous', ...US });
const coffee = (await rest('PUT', '/session/scope', { storeKey: 'mcf-brand-malva-coffee' }, a.json.token)).json.token;
const drinks = (await rest('PUT', '/session/scope', { storeKey: 'mcf-brand-malva-drinks' }, (await rest('POST', '/session', { grant_type: 'anonymous', ...US })).json.token)).json.token;
const sel = (await ct('/product-selections/key=mcf-selection-malva-coffee')).id;

const cats = await ct('/categories?limit=200');
const bySlug = new Map(cats.results.map((c) => [c.slug['en-US'], c]));
for (const slug of ['pods', 'coffee', 'machines']) {
  const c = bySlug.get(slug);
  if (!c) { console.log(slug, 'not a category slug'); continue; }
  const ctCount = (await ct('/products/search', { method: 'POST', body: JSON.stringify({ query: { and: [{ exact: { field: 'productSelections', value: sel } }, { exact: { field: 'categoriesSubTree', value: c.id } }, { and: [{ exact: { field: 'variants.prices.currencyCode', value: 'USD' } }, { exact: { field: 'variants.prices.country', value: 'US' } }] }] }, limit: 1 }) })).total;
  const cil = await gql(coffee, 'query($f:ProductFilter){ search(first:1, filter:$f){ totalCount } }', { f: { categorySlug: slug, priceMin: 0 } });
  console.log(`category ${slug}: ct categoriesSubTree ${ctCount} | cil categorySlug ${cil.data?.search?.totalCount}`);
}
for (const [label, token] of [['coffee scope', coffee], ['drinks scope', drinks], ['unscoped', a.json.token]]) {
  const r = await gql(token, '{ categories { slug } }');
  console.log(`categories query, ${label}: ${r.data?.categories?.length} roots`, JSON.stringify((r.data?.categories ?? []).map((c) => c.slug).slice(0, 8)));
}
const cc = await ct('/categories?limit=1');
console.log('commercetools categories total:', cc.total);
