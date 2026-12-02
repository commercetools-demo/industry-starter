// X7-06: reads reviews, recurrence policies and Noah's subscriptions from a running dev server and prints them as stable JSON.
// Run once with CIL_DOMAINS=session and once with CIL_DOMAINS=session,reviews,subscriptions, then diff. Only reads; no demo data changes.
// Usage: node scripts/cil/parity-reviews-subs.mjs [baseUrl] [productId] > out.json
const base = process.argv[2] ?? 'http://localhost:3100';
const pid = process.argv[3] ?? 'fe49f0b8-51be-43f3-8d97-5c4be536357f';
const jar = new Map();
const get = async (method, path, body) => {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') }, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
  return { status: r.status, body: await r.json().catch(() => null) };
};
const out = {};
for (const sort of ['newest', 'highest', 'lowest']) for (const page of [0, 1]) out[`reviews ${sort} p${page}`] = await get('GET', `/api/reviews?productId=${pid}&sort=${sort}&page=${page}`);
out.policies = await get('GET', '/api/recurrence-policies?locale=en-US');
out.signIn = (await get('POST', '/api/auth/demo-login', { key: 'mcf-customer-noah' })).status;
const subs = await get('GET', '/api/recurring-orders');
out.subscriptions = subs;
const first = subs.body?.subscriptions?.[0]?.id;
if (first) out.subscriptionOne = await get('GET', `/api/recurring-orders/${first}`);
out.foreign = await get('GET', '/api/recurring-orders/3f1c2a9e-7a1b-4c53-9d0e-1a2b3c4d5e6f');
console.log(JSON.stringify(out, null, 1));
