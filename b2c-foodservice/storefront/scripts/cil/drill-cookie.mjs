// X8: tampered malva-cil cookie must not break anything: reads still work (fall back), no sign-out. Prints statuses only.
const base = process.argv[2] ?? 'http://localhost:3001';
const r = await fetch(base + '/api/auth/demo-login', { method: 'POST', headers: { 'content-type': 'application/json', cookie: 'malva-locale=en-US' }, body: JSON.stringify({ key: 'mcf-customer-noah' }) });
const jar = Object.fromEntries(r.headers.getSetCookie().map((c) => c.split(';')[0].split(/=(.*)/s).slice(0, 2)));
console.log('sign in', r.status, 'cookies:', Object.keys(jar).join(','));
const send = async (label, cookies, path) => { const x = await fetch(base + path, { headers: { cookie: 'malva-locale=en-US; ' + Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ') } }); const j = await x.json().catch(() => ({})); console.log(label, path, x.status, j.list ? `items=${j.list.items.length}` : j.customer ? 'customer' : ''); };
await send('valid cookie   ', jar, '/api/shopping-lists');
const bad = { ...jar, 'malva-cil': 'tampered.' + (jar['malva-cil'] ?? 'x').slice(9) };
await send('tampered cookie', bad, '/api/shopping-lists');
await send('tampered cookie', bad, '/api/auth/me');
await send('tampered cookie', bad, '/api/recurring-orders');
const { 'malva-cil': _, ...without } = jar;
await send('no cil cookie  ', without, '/api/shopping-lists');
