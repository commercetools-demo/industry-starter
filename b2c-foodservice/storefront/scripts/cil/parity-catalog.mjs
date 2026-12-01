// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
// X2-11 (D7 part 2): live parity of the catalog. For each brand x market it compares Product Search (brand selection) with a CIL
// session scoped to the brand Store: slug sets, payable prices, and, once X3 is live (OA-X-c), `ctId` against the commercetools id.
// Read-only. Reads .env.local. Prints slugs, counts and cents; never a token or a secret. Exit 1 on any difference.
//   node scripts/cil/parity-catalog.mjs > ../plans/evidence/X2/parity-output.txt
import { liveUrls, loadEnvLocal } from './record.mjs';

const env = loadEnvLocal();
const urls = liveUrls(env);
const BRANDS = {
  'malva-coffee': { store: 'mcf-brand-malva-coffee', selection: 'mcf-selection-malva-coffee' },
  'malva-drinks': { store: 'mcf-brand-malva-drinks', selection: 'mcf-selection-malva-drinks' },
};
const MARKETS = {
  'en-US': { locale: 'en-US', currency: 'USD', country: 'US' },
  'en-CA': { locale: 'en-CA', currency: 'CAD', country: 'CA' },
};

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

async function ctSide(token, selectionKey, m) {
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
    const price = v?.price?.discounted?.value ?? v?.price?.value;
    out.set(p.json?.slug?.[m.locale], { id: hit.id, cents: price?.centAmount });
  }
  return out;
}

const rest = async (method, path, body, tok) => {
  const res = await fetch(`${urls.identity}${path}`, {
    method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
};
// ctId is probed separately: before OA-X-c the field does not exist and would fail the whole query.
const SEARCH = (withCtId) => `query($first:Int!,$filter:ProductFilter){ search(first:$first, filter:$filter){ totalCount nodes{ slug ${withCtId ? 'ctId' : ''} price{ amount } } } }`;
const gql = async (tok, query, variables) => {
  const res = await fetch(urls.graphql, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${tok}` }, body: JSON.stringify({ query, variables }) });
  return res.json().catch(() => null);
};

async function cilSide(brand, m) {
  const a = await rest('POST', '/session', { grant_type: 'anonymous', ...m });
  const s = await rest('PUT', '/session/scope', { storeKey: BRANDS[brand].store }, a.json.token); // the scope call returns the NEW token
  const vars = { first: 100, filter: { priceMin: 0 } };
  let r = await gql(s.json.token, SEARCH(true), vars);
  let withCtId = true;
  if (r?.errors) {
    withCtId = false;
    r = await gql(s.json.token, SEARCH(false), vars);
  }
  const nodes = r?.data?.search?.nodes ?? [];
  return { withCtId, map: new Map(nodes.map((n) => [n.slug, { id: n.ctId, cents: n.price ? Math.round(Number(n.price.amount) * 100) : undefined }])), total: r?.data?.search?.totalCount };
}

let ok = true;
const token = await ctToken();
for (const brand of Object.keys(BRANDS)) {
  for (const [mk, m] of Object.entries(MARKETS)) {
    const a = await ctSide(token, BRANDS[brand].selection, m);
    const b = await cilSide(brand, m);
    const onlyCt = [...a.keys()].filter((k) => !b.map.has(k));
    const onlyCil = [...b.map.keys()].filter((k) => !a.has(k));
    const price = [...b.map.keys()].filter((k) => a.has(k) && a.get(k).cents !== b.map.get(k).cents).map((k) => `${k}: ct ${a.get(k).cents} cil ${b.map.get(k).cents}`);
    const ids = b.withCtId ? [...b.map.keys()].filter((k) => a.has(k) && a.get(k).id !== b.map.get(k).id) : [];
    const same = onlyCt.length + onlyCil.length + price.length + ids.length === 0;
    ok &&= same;
    console.log(`${same ? 'OK  ' : 'FAIL'} ${brand} ${mk}: ct ${a.size}, cil ${b.map.size} (totalCount ${b.total}); only ct ${JSON.stringify(onlyCt)}; only cil ${JSON.stringify(onlyCil)}; price diffs ${JSON.stringify(price)}; ctId ${b.withCtId ? `diffs ${ids.length}` : 'not live yet (OA-X-c)'}`);
  }
}
process.exit(ok ? 0 : 1);
