// X2-00 spike: does a brand-Store-scoped CIL session see the same catalog as Product Search with the brand selection?
// Read-only. Prints slugs, counts and cents; never a token or secret.
import { readFileSync } from 'node:fs';
import { GQL, rest } from './lib.mjs';

const env = Object.fromEntries(readFileSync(new URL('../../../../../b2c-foodservice/storefront/.env.local', import.meta.url), 'utf8')
  .split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.split('=')[0], l.slice(l.indexOf('=') + 1).replace(/^["']|["']$/g, '')]));

const BRANDS = { 'malva-coffee': { store: 'mcf-brand-malva-coffee', selection: 'mcf-selection-malva-coffee' }, 'malva-drinks': { store: 'mcf-brand-malva-drinks', selection: 'mcf-selection-malva-drinks' } };
const MARKETS = { 'en-US': { locale: 'en-US', currency: 'USD', country: 'US' }, 'en-CA': { locale: 'en-CA', currency: 'CAD', country: 'CA' } };

// ---- commercetools (read-only, app client) ----
async function ctToken() {
  const res = await fetch(`${env.CTP_AUTH_URL}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${Buffer.from(`${env.CTP_CLIENT_ID}:${env.CTP_CLIENT_SECRET}`).toString('base64')}` },
    body: 'grant_type=client_credentials',
  });
  return (await res.json()).access_token;
}
const CT = `${env.CTP_API_URL}/${env.CTP_PROJECT_KEY}`;
const ct = async (token, path, init) => {
  const res = await fetch(CT + path, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } });
  return { status: res.status, json: await res.json().catch(() => null) };
};

async function ctSearch(token, selectionKey, m) {
  const sel = await ct(token, `/product-selections/key=${selectionKey}`);
  const body = {
    query: { and: [
      { exact: { field: 'productSelections', value: sel.json.id } },
      { and: [{ exact: { field: 'variants.prices.currencyCode', value: m.currency } }, { exact: { field: 'variants.prices.country', value: m.country } }] },
    ] },
    limit: 100, offset: 0, sort: [{ field: 'name', language: m.locale, order: 'asc' }],
  };
  const r = await ct(token, '/products/search', { method: 'POST', body: JSON.stringify(body) });
  const out = new Map();
  for (const hit of r.json?.results ?? []) {
    const p = await ct(token, `/product-projections/${hit.id}?priceCurrency=${m.currency}&priceCountry=${m.country}`);
    const v = p.json?.masterVariant;
    const price = v?.scopedPrice?.currentValue ?? v?.price?.discounted?.value ?? v?.price?.value;
    out.set(p.json?.slug?.[m.locale], { sku: v?.sku, cents: price?.centAmount });
  }
  return { total: r.json?.total, map: out };
}

// ---- CIL ----
const gql = async (token, query, variables) => {
  const res = await fetch(GQL, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ query, variables }) });
  return { status: res.status, json: await res.json().catch(() => null) };
};
async function scopedToken(brand, m) {
  const a = await rest('POST', '/session', { grant_type: 'anonymous', ...m });
  if (a.status !== 200) throw new Error(`mint ${a.status}`);
  if (brand) {
    const s = await rest('PUT', '/session/scope', { storeKey: BRANDS[brand].store }, a.json.token);
    console.log(`  scope ${BRANDS[brand].store}: status ${s.status}`, s.status === 200 ? '' : JSON.stringify(s.json).slice(0, 160));
    if (s.status >= 300) return { token: a.json.token, scoped: false };
    return { token: s.json.token, scoped: true };
  }
  return { token: a.json.token, scoped: !!brand };
}
const SEARCH = `query($first:Int!,$filter:ProductFilter,$q:String){ search(first:$first, filter:$filter, query:$q){ totalCount nodes{ slug price{ amount currencyCode } defaultVariant{ sku } } facets{ code options{ value count } } } }`;
const cilSearch = async (token, first, filter, q) => gql(token, SEARCH, { first, filter, q });

console.log('## brand x market: slug sets and prices');
const t = await ctToken();
let allEqual = true;
for (const brand of Object.keys(BRANDS)) for (const [mk, m] of Object.entries(MARKETS)) {
  console.log(`\n# ${brand} ${mk}`);
  const ctRes = await ctSearch(t, BRANDS[brand].selection, m);
  const { token, scoped } = await scopedToken(brand, m);
  const r = await cilSearch(token, 100);
  if (r.status !== 200 || r.json?.errors) { console.log('  CIL error', r.status, JSON.stringify(r.json?.errors ?? r.json).slice(0, 300)); allEqual = false; continue; }
  const cil = new Map(r.json.data.search.nodes.map((n) => [n.slug, { sku: n.defaultVariant?.sku, cents: n.price ? Math.round(Number(n.price.amount) * 100) : undefined }]));
  const onlyCt = [...ctRes.map.keys()].filter((k) => !cil.has(k));
  const onlyCil = [...cil.keys()].filter((k) => !ctRes.map.has(k));
  const priceDiff = [...cil.keys()].filter((k) => ctRes.map.has(k) && ctRes.map.get(k).cents !== cil.get(k).cents).map((k) => `${k}: ct ${ctRes.map.get(k).cents} cil ${cil.get(k).cents}`);
  const mod = [...cil.values()].filter((v) => /^MCF-MOD-/.test(v.sku ?? '')).length;
  console.log(`  scoped=${scoped} ct total=${ctRes.total} (${ctRes.map.size} read) | cil totalCount=${r.json.data.search.totalCount} (${cil.size} read)`);
  console.log(`  only in ct: ${onlyCt.length} ${JSON.stringify(onlyCt.slice(0, 5))} | only in cil: ${onlyCil.length} ${JSON.stringify(onlyCil.slice(0, 5))}`);
  console.log(`  price differences: ${priceDiff.length} ${JSON.stringify(priceDiff.slice(0, 5))} | MCF-MOD-* in cil: ${mod}`);
  if (onlyCt.length || onlyCil.length || priceDiff.length || mod) allEqual = false;
}
console.log('\nALL EQUAL:', allEqual);

console.log('\n## MAX_FIRST');
const us = MARKETS['en-US'];
const base = await scopedToken(null, us);
for (const n of [100, 101, 250]) {
  const r = await cilSearch(base.token, n);
  console.log(`first ${n}: status ${r.status}`, r.json?.errors ? `error ${JSON.stringify(r.json.errors[0]?.extensions ?? r.json.errors[0]?.message).slice(0, 160)}` : `nodes ${r.json?.data?.search?.nodes?.length}`);
}

console.log('\n## category filter and facets (unscoped, en-US)');
const all = await cilSearch(base.token, 1);
console.log('totalCount unscoped:', all.json?.data?.search?.totalCount);
console.log('facet codes:', (all.json?.data?.search?.facets ?? []).map((f) => `${f.code}(${f.options.length})`).join(', '));
const cats = await gql(base.token, '{ categories { slug children { slug } } }');
console.log('categories query status', cats.status, JSON.stringify(cats.json?.errors ?? '').slice(0, 160));
const roots = cats.json?.data?.categories ?? [];
for (const c of roots.slice(0, 4)) {
  const r = await cilSearch(base.token, 1, { categorySlug: c.slug });
  console.log(`categorySlug ${c.slug}: totalCount ${r.json?.data?.search?.totalCount}, children ${c.children?.length ?? 0}`);
}
const roast = (all.json?.data?.search?.facets ?? []).find((f) => /roast/.test(f.code));
if (roast) {
  const v = roast.options[0]?.value;
  for (const code of [roast.code, 'roast']) {
    const r = await cilSearch(base.token, 1, { attributes: [{ code, values: [v] }] });
    console.log(`attribute code "${code}" value ${v}: status ${r.status} totalCount ${r.json?.data?.search?.totalCount} ${r.json?.errors ? JSON.stringify(r.json.errors[0]?.message).slice(0, 100) : ''}`);
  }
}

console.log('\n## top-24 overlap for free-text queries (unscoped coffee brand store vs ct search)');
const { token: coffeeTok } = await scopedToken('malva-coffee', us);
for (const q of ['espresso', 'decaf', 'vertuo', 'milk', 'gift']) {
  const r = await cilSearch(coffeeTok, 24, undefined, q);
  console.log(`${q}: cil ${r.json?.data?.search?.totalCount} results, first: ${(r.json?.data?.search?.nodes ?? []).slice(0, 3).map((n) => n.slug).join(', ')}`);
}

console.log('\n## prices with a customerGroup');
const prices = await ct(t, '/standalone-prices?limit=1');
console.log('standalone prices status', prices.status, 'total', prices.json?.total);
