// X4-06: drives /api/shopping-lists of a running dev server as a demo customer and prints status and shape only.
// Start the server with CIL_DOMAINS=session,catalog,lists, then: node scripts/cil/live-lists.mjs [baseUrl] [demoKey]
// It saves one product, reads the list, removes it again, and leaves the customer's list as it found it.
const base = process.argv[2] ?? 'http://localhost:3100';
const key = process.argv[3] ?? 'mcf-customer-noah';
const jar = new Map();
const call = async (method, path, body) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  for (const c of res.headers.getSetCookie()) {
    const [kv] = c.split(';');
    const i = kv.indexOf('=');
    kv.slice(i + 1) === '' ? jar.delete(kv.slice(0, i)) : jar.set(kv.slice(0, i), kv.slice(i + 1));
  }
  return { status: res.status, json: await res.json().catch(() => ({})) };
};
const brief = (l) => (l ? { id: String(l.id).slice(0, 12), version: l.version, items: l.items.map((i) => ({ productId: i.productId, variantId: i.variantId, name: i.name, card: i.product ? { id: i.product.id, sku: i.product.sku, from: i.product.price?.from } : null })) } : null);

console.log('sign in', (await call('POST', '/api/auth/demo-login', { key })).status, 'cookies:', [...jar.keys()].join(','));
const before = await call('GET', '/api/shopping-lists');
console.log('GET before', before.status, JSON.stringify(brief(before.json.list)));

const productId = process.argv[4] ?? 'fe49f0b8-51be-43f3-8d97-5c4be536357f';
const sku = process.argv[5] ?? 'MCFCOFCOLDBREW250WB';
const bad = await call('POST', '/api/shopping-lists', { productId: 'f8716393-8508-46cb-865a-7dac4731e22a', sku });
console.log('POST sku of another product (expect 422)', bad.status);
const saved = await call('POST', '/api/shopping-lists', { productId, sku });
console.log('POST save', saved.status, JSON.stringify(brief(saved.json.list)));
const again = await call('POST', '/api/shopping-lists', { productId, sku });
console.log('POST save again (no second line)', again.status, again.json.list?.items?.length);
const full = await call('GET', '/api/shopping-lists');
console.log('GET with products', full.status, JSON.stringify(brief(full.json.list)));
const ids = await call('GET', '/api/shopping-lists?view=ids');
console.log('GET view=ids', ids.status, JSON.stringify(brief(ids.json.list)));
const legacy = await call('POST', '/api/shopping-lists', { merge: [productId] });
console.log('POST merge (lib/ct path)', legacy.status, legacy.json.list?.items?.length);
const del = await call('DELETE', `/api/shopping-lists?productId=${productId}`);
console.log('DELETE', del.status, JSON.stringify(brief(del.json.list)));
const after = await call('GET', '/api/shopping-lists?view=ids');
console.log('GET after', after.status, after.json.list?.items?.length ?? null);
