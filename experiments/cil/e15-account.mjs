// X5-00 spike: updateProfile and changePassword on a THROWAWAY customer (registered here, deleted at the end). Prints shapes and codes only.
// Needs the dev server (default http://localhost:3100) for register and delete. Usage (from b2c-foodservice/storefront): node ../../experiments/cil/e15-account.mjs
import { randomBytes } from 'node:crypto';
import { liveUrls, loadEnvLocal } from '../../b2c-foodservice/storefront/scripts/cil/record.mjs';

const base = process.argv[2] ?? 'http://localhost:3100';
const urls = liveUrls(loadEnvLocal());
const market = { locale: 'en-US', currency: 'USD', country: 'US' };
const email = `x5-spike-${randomBytes(4).toString('hex')}@example.com`;
const pw1 = `Aa1!${randomBytes(9).toString('hex')}`;
const pw2 = `Bb2!${randomBytes(9).toString('hex')}`;
const jar = new Map();
const app = async (path, body) => {
  const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') }, body: JSON.stringify(body) });
  for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
  return { status: r.status, json: await r.json().catch(() => ({})) };
};
const post = async (url, body, token) => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => ({})) };
};
const gql = async (token, query, variables = {}) => (await post(urls.graphql, { operationName: 'E15', query, variables }, token)).json;
const login = async (password) => {
  const anon = await post(`${urls.identity}/session`, { grant_type: 'anonymous', ...market });
  return (await post(`${urls.identity}/session`, { grant_type: 'password', email, password, ...market }, anon.json.token)).json.token;
};
const show = (l, v) => console.log(`\n## ${l}\n${JSON.stringify(v, null, 1).slice(0, 1200)}`);
const ME = 'query E15 { shoppingLists { id } }';

const reg = await app('/api/auth/register', { email, password: pw1, firstName: 'Spike', lastName: 'Thrower' });
console.log('register', reg.status);
let t1 = await login(pw1);
show('0 customer before', await gql(t1, ME));

show('1 updateProfile firstName only', await gql(t1, 'mutation E15 { updateProfile(input:{firstName:"Spike2"}) { customer { firstName lastName } userErrors { code field } } }'));
show('1b customer after', await gql(t1, ME));

show('2a changePassword wrong current', await gql(t1, 'mutation E15($c:String!,$n:String!) { changePassword(currentPassword:$c,newPassword:$n) { userErrors { code field } } }', { c: 'definitely-wrong-1A!', n: pw2 }));
show('2b changePassword right current', await gql(t1, 'mutation E15($c:String!,$n:String!) { changePassword(currentPassword:$c,newPassword:$n) { customer { firstName } userErrors { code field } } }', { c: pw1, n: pw2 }));
show('3a old CIL token after change', await gql(t1, ME));
const t2 = await login(pw2);
show('3b new password CIL sign-in works (token present)', { ok: typeof t2 === 'string' });
const old = await app('/api/auth/login', { email, password: pw1 });
const neu = await app('/api/auth/login', { email, password: pw2 });
console.log('\n## 2c platform login old password', old.status, '| new password', neu.status);

const del = await app('/api/account/delete', { confirmPassword: pw2 });
console.log('\n## cleanup: delete throwaway customer', del.status);
