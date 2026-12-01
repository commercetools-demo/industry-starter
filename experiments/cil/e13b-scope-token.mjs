// X2-00 follow-up: does PUT /session/scope return a new token that carries the scope? Prints field names and counts only.
import { GQL, rest } from './lib.mjs';
const US = { locale: 'en-US', currency: 'USD', country: 'US' };
const count = async (token) => {
  const res = await fetch(GQL, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ query: '{ search(first:1){ totalCount } }' }) });
  return (await res.json()).data?.search?.totalCount;
};
for (const store of ['mcf-brand-malva-drinks', 'mcf-brand-malva-coffee', 'does-not-exist']) {
  const a = await rest('POST', '/session', { grant_type: 'anonymous', ...US });
  const s = await rest('PUT', '/session/scope', { storeKey: store }, a.json.token);
  console.log(`\n${store}: status ${s.status}, body fields [${s.json && typeof s.json === 'object' ? Object.keys(s.json) : typeof s.json}]`);
  if (s.json?.message || s.json?.error) console.log('  message:', JSON.stringify(s.json.message ?? s.json.error).slice(0, 200));
  console.log('  count with OLD token:', await count(a.json.token));
  if (s.json?.token) console.log('  count with NEW token:', await count(s.json.token), '| new token differs:', s.json.token !== a.json.token);
}
const a = await rest('POST', '/session', { grant_type: 'anonymous', ...US });
const g = await rest('GET', '/session', undefined, a.json.token);
console.log('\nGET /session status', g.status, 'fields', g.json && typeof g.json === 'object' ? Object.keys(g.json) : '');
