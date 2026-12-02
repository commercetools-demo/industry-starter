// X6-05: reads /api/channels and /api/availability of a running dev server and prints them as stable JSON.
// Run it once with CIL_DOMAINS= and once with CIL_DOMAINS=stores, then diff the two outputs.
// Usage: node scripts/cil/parity-stores.mjs [baseUrl] > out.json
const base = process.argv[2] ?? 'http://localhost:3100';
const get = async (path) => { const r = await fetch(base + path, { headers: { cookie: 'malva-locale=en-US' } }); return { status: r.status, body: await r.json().catch(() => null) }; };
const skus = ['MCFCOFCOLDBREW250WB', 'MCFCOFCOLDBREW250FRE', 'NO-SUCH-SKU-1'];
const out = { channelsUS: await get('/api/channels?country=US'), channelsCA: await get('/api/channels?country=CA') };
for (const sku of skus) out[`availability ${sku}`] = await get(`/api/availability?sku=${sku}&country=US`);
console.log(JSON.stringify(out, null, 1));
