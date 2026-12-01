// X1-00 spike: session lifetime and refresh. Prints statuses, field NAMES and expires_in only, never a token or password.
import { readFileSync } from 'node:fs';
import { GQL, rest } from './lib.mjs';
const env = Object.fromEntries(readFileSync(new URL('../../../../../b2c-foodservice/storefront/.env.local', import.meta.url), 'utf8')
  .split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.split('=')[0], l.slice(l.indexOf('=') + 1).replace(/^["']|["']$/g, '')]));

const US = { locale: 'en-US', currency: 'USD', country: 'US' };
const brief = (label, r) => console.log(`${label}: status ${r.status}`, r.json && typeof r.json === 'object' ? `fields [${Object.keys(r.json)}]` : '', r.json?.expires_in ? `expires_in ${r.json.expires_in}` : '', r.json?.identity ?? '');
const viewer = async (token) => {
  const res = await fetch(GQL, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ query: '{ viewer { country } }' }) });
  return res.status;
};

console.log('## 2. anonymous, then refresh');
const a = await rest('POST', '/session', { grant_type: 'anonymous', ...US });
brief('mint anonymous', a);
console.log('token bytes (anonymous):', a.json.token.length);
const variants = [
  ['refresh {grant_type:refresh} + Bearer', () => rest('POST', '/session', { grant_type: 'refresh' }, a.json.token)],
  ['refresh {grant_type:refresh_token, token}', () => rest('POST', '/session', { grant_type: 'refresh_token', token: a.json.token })],
  ['refresh {grant_type:refresh, token} no auth', () => rest('POST', '/session', { grant_type: 'refresh', token: a.json.token })],
  ['refresh {grant_type:refresh, refresh_token} + Bearer', () => rest('POST', '/session', { grant_type: 'refresh', refresh_token: a.json.token }, a.json.token)],
];
let working;
for (const [label, run] of variants) {
  const r = await run();
  brief(label, r);
  if (r.status === 200 && r.json.token) {
    console.log('  new token is a different string:', r.json.token !== a.json.token);
    console.log('  old token still works for viewer:', await viewer(a.json.token), '| new token:', await viewer(r.json.token));
    working ??= label;
  } else if (r.json && typeof r.json === 'object') {
    console.log('  error body keys:', Object.keys(r.json), 'message:', JSON.stringify(r.json.message ?? r.json.error ?? '').slice(0, 120));
  }
}
console.log('working refresh form:', working ?? 'none of the tried forms');

console.log('\n## 3. customer, then refresh');
const anon2 = await rest('POST', '/session', { grant_type: 'anonymous', ...US });
const c = await rest('POST', '/session', { grant_type: 'password', email: 'noah.patel@example.com', password: env.DEMO_LOGIN_PASSWORD, ...US }, anon2.json.token);
brief('customer sign-in', c);
console.log('token bytes (customer):', c.json.token.length);
const cr = await rest('POST', '/session', { grant_type: 'refresh' }, c.json.token);
brief('customer refresh {grant_type:refresh} + Bearer', cr);

console.log('\n## 6. password grant without the anonymous bearer');
brief('password without bearer', await rest('POST', '/session', { grant_type: 'password', email: 'noah.patel@example.com', password: env.DEMO_LOGIN_PASSWORD, ...US }));

console.log('\n## 5. revoke, then refresh and query');
const a3 = await rest('POST', '/session', { grant_type: 'anonymous', ...US });
const del = await rest('DELETE', '/session', undefined, a3.json.token);
console.log('DELETE /session status', del.status);
brief('refresh after revoke', await rest('POST', '/session', { grant_type: 'refresh' }, a3.json.token));
console.log('viewer after revoke status', await viewer(a3.json.token));

console.log('\n## 7. PATCH, old token still works?');
const a4 = await rest('POST', '/session', { grant_type: 'anonymous', ...US });
const p = await rest('PATCH', '/session', { locale: 'en-CA', currency: 'CAD', country: 'CA' }, a4.json.token);
brief('PATCH', p);
console.log('old token viewer status', await viewer(a4.json.token), '| new token', await viewer(p.json.token));
