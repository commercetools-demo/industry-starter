// X8-01: one read-only parity runner. Reads the same routes from two running servers (A: CIL_DOMAINS empty, B: domains on, or a
// broken CIL for the failure drill) and prints one line per check. Exit 1 on any difference. Prints statuses only, no bodies.
// Usage: node scripts/cil/parity-all.mjs [baseA] [baseB] [demoKey]
import { isDeepStrictEqual } from 'node:util';
const [A, B, key] = [process.argv[2] ?? 'http://localhost:3000', process.argv[3] ?? 'http://localhost:3001', process.argv[4] ?? 'mcf-customer-noah'];
const PRODUCTS = ['230931da-293d-4a23-8587-347aaf023d99', '9b9a5a74-103b-4928-912a-d5e8e49be7bc', 'fe49f0b8-51be-43f3-8d97-5c4be536357f'];
const SKUS = ['MCFCOFCOLDBREW250WB', 'MCFCOFCOLDBREW250FRE', 'NO-SUCH-SKU-1'];

function client(base) {
  const jar = new Map();
  return async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie: ['malva-locale=en-US', ...[...jar].map(([k, v]) => `${k}=${v}`)].join('; ') }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); kv.slice(i + 1) === '' ? jar.delete(kv.slice(0, i)) : jar.set(kv.slice(0, i), kv.slice(i + 1)); }
    return { status: r.status, body: await r.json().catch(() => null), cookies: [...jar.keys()] };
  };
}
const a = client(A), b = client(B);
let failed = 0;
const check = async (name, method, path, body, pick = (x) => x) => {
  const [ra, rb] = [await a(method, path, body), await b(method, path, body)];
  const same = ra.status === rb.status && isDeepStrictEqual(pick(ra.body), pick(rb.body));
  if (!same) failed++;
  console.log(`${same ? 'OK  ' : 'DIFF'} ${name} (${ra.status}/${rb.status})`);
};

await check('channels US', 'GET', '/api/channels?country=US');
await check('channels CA', 'GET', '/api/channels?country=CA');
for (const s of SKUS) await check(`availability ${s}`, 'GET', `/api/availability?sku=${s}&country=US`);
for (const p of PRODUCTS) for (const sort of ['newest', 'highest']) await check(`reviews ${p.slice(0, 8)} ${sort}`, 'GET', `/api/reviews?productId=${p}&sort=${sort}&page=0`);
await check('recurrence policies', 'GET', '/api/recurrence-policies?locale=en-US');
// Known difference: free-text search matches more broadly on CIL (more results). Reported, not counted as a failure.
for (const q of ['coffee', 'espresso', 'pods']) {
  const [ra, rb] = [await a('GET', `/api/search?q=${q}`), await b('GET', `/api/search?q=${q}`)];
  console.log(`NOTE search "${q}" total ${ra.body?.total}/${rb.body?.total} (known: CIL text match is broader)`);
}

await check('sign in', 'POST', '/api/auth/demo-login', { key }, (x) => x && { ok: !!x.customer });
// list id and version differ by design (CIL: opaque id, version 0); compare the saved products only
await check('shopping list (full)', 'GET', '/api/shopping-lists', undefined, (x) => x?.list?.items?.map((i) => [i.productId, i.variantId, i.name, i.product?.price?.from?.centAmount]));
await check('shopping list (ids)', 'GET', '/api/shopping-lists?view=ids', undefined, (x) => x?.list?.items?.map((i) => i.productId));
await check('subscriptions', 'GET', '/api/recurring-orders');
await check('reviews with mine', 'GET', `/api/reviews?productId=${PRODUCTS[0]}&page=0`);
await check('profile', 'GET', '/api/account/profile');
console.log(failed === 0 ? 'ALL EQUAL' : `${failed} DIFFERENCE(S)`);
process.exit(failed === 0 ? 0 : 1);
