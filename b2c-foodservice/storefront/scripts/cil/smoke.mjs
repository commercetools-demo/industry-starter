// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
// Live smoke list for the CIL project (gate G2). One line OK or FAIL per check; exit code 1 on any failure. Reads .env.local.
// X0 holds the core checks; X3 adds the extension checks and X8 the rest. Prints no token and no secret.
import { liveUrls, loadEnvLocal } from './record.mjs';

const urls = liveUrls(loadEnvLocal());
const US = { locale: 'en-US', currency: 'USD', country: 'US' };
const CA = { locale: 'en-CA', currency: 'CAD', country: 'CA' };

const rest = async (path, method, body, token) => {
  const res = await fetch(`${urls.identity}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
};
const gql = async (token, query) => {
  const res = await fetch(urls.graphql, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ operationName: 'CilViewer', query, variables: {} }),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
};
const VIEWER = 'query CilViewer { viewer { locale country currency } }';

const checks = [];
let token;
checks.push(['anonymous mint', async () => {
  const r = await rest('/session', 'POST', { grant_type: 'anonymous', ...US });
  token = r.json.token;
  return r.status === 200 && typeof token === 'string' && r.json.identity === 'anonymous' && r.json.expires_in > 3600;
}]);
checks.push(['CilViewer answers en-US USD US', async () => {
  const v = (await gql(token, VIEWER)).json.data?.viewer;
  return v?.locale === 'en-US' && v?.currency === 'USD' && v?.country === 'US';
}]);
checks.push(['PATCH to en-CA gives CAD CA', async () => {
  // PATCH returns a new token; the old one keeps the old presentment.
  const p = await rest('/session', 'PATCH', CA, token);
  const v = (await gql(p.json.token, VIEWER)).json.data?.viewer;
  return p.status === 200 && typeof p.json.token === 'string' && v?.currency === 'CAD' && v?.country === 'CA';
}]);

let failed = 0;
for (const [name, run] of checks) {
  let ok = false;
  try {
    ok = await run();
  } catch {
    ok = false;
  }
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}`);
}
process.exit(failed ? 1 : 0);
