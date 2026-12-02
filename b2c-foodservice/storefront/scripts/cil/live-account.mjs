// X5-04: drives the account routes of a running dev server as a THROWAWAY customer (registered and deleted here; no demo customer is touched).
// Start the server with CIL_DOMAINS=session,account, then: node scripts/cil/live-account.mjs [baseUrl]. Prints statuses and shapes only.
import { randomBytes } from 'node:crypto';
const base = process.argv[2] ?? 'http://localhost:3100';
const email = `x5-live-${randomBytes(4).toString('hex')}@example.com`;
const pw1 = `Aa1!${randomBytes(9).toString('hex')}`;
const pw2 = `Bb2!${randomBytes(9).toString('hex')}`;
let jar = new Map();
const call = async (method, path, body) => {
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); kv.slice(i + 1) === '' ? jar.delete(kv.slice(0, i)) : jar.set(kv.slice(0, i), kv.slice(i + 1)); }
  return { status: res.status, json: await res.json().catch(() => ({})) };
};
const names = (r) => r.json.profile ? `${r.json.profile.firstName} ${r.json.profile.lastName}` : JSON.stringify(r.json.error ?? r.json);
const cookies = () => [...jar.keys()].join(',');

console.log('register', (await call('POST', '/api/auth/register', { email, password: pw1, firstName: 'Live', lastName: 'Thrower' })).status, 'cookies:', cookies());
const n1 = await call('PATCH', '/api/account/profile', { firstName: 'Liveone' });
console.log('PATCH first name only (CIL)', n1.status, names(n1));
console.log('GET profile', names(await call('GET', '/api/account/profile')));
const ph = await call('PATCH', '/api/account/profile', { phone: '+1 555 010 2000' });
console.log('PATCH phone (lib/ct; no address gives 422 no_address)', ph.status, JSON.stringify(ph.json.error?.fields ?? null));
const wrong = await call('POST', '/api/account/password', { currentPassword: 'definitely-wrong-1A!', newPassword: pw2 });
console.log('password wrong current', wrong.status, wrong.json.error?.code);
const ok = await call('POST', '/api/account/password', { currentPassword: pw1, newPassword: pw2 });
console.log('password change', ok.status, JSON.stringify(ok.json), 'cookies:', cookies());
console.log('CIL session still works after the change (GET shopping-lists ids)', (await call('GET', '/api/shopping-lists?view=ids')).status);
await call('POST', '/api/auth/logout');
jar = new Map();
console.log('login old password', (await call('POST', '/api/auth/login', { email, password: pw1 })).status);
console.log('login new password', (await call('POST', '/api/auth/login', { email, password: pw2 })).status);
console.log('delete throwaway customer', (await call('POST', '/api/account/delete', { confirmPassword: pw2 })).status);
