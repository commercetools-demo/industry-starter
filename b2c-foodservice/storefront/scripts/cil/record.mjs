// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
// Records one live CIL operation as a mock fixture (X0-08). Reads storefront/.env.local.
//
//   node scripts/cil/record.mjs --op CilViewer [--vars '{"a":1}'] [--scope all|malva-coffee|malva-drinks]
//     [--identity anonymous|customer] [--demo noah] [--market en-US|en-CA]
//
// Writes scripts/mock-cil/fixtures/<Op>/<hash>.json. Before writing it removes any property named `token` and fails if the JSON holds
// `Bearer`, `eyJ` or the demo password.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixtureKey } from '../mock-cil/fixture-key.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[i + 1]?.startsWith('--') || argv[i + 1] === undefined ? 'true' : argv[++i];
  }
  return out;
}

export function loadEnvLocal() {
  const file = resolve(root, '.env.local');
  const env = { ...process.env };
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
  return env;
}

export function liveUrls(env) {
  const key = env.CIL_PROJECT_KEY || env.CTP_PROJECT_KEY;
  if (!key) throw new Error('CIL_PROJECT_KEY or CTP_PROJECT_KEY missing in .env.local');
  const region = env.CIL_REGION || 'us-central1.gcp';
  const environment = env.CIL_ENVIRONMENT || 'main';
  return {
    identity: `https://auth.integration-layer.${region}.commercetools.com/${key}/${environment}`,
    graphql: `https://graphql.integration-layer.${region}.commercetools.com/${key}/${environment}/graphql`,
  };
}

const MARKETS = {
  'en-US': { locale: 'en-US', currency: 'USD', country: 'US' },
  'en-CA': { locale: 'en-CA', currency: 'CAD', country: 'CA' },
};

async function post(url, body, token, method = 'POST') {
  const res = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

function findDocument(op) {
  const dir = resolve(root, 'lib/cil/documents');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.graphql'))) {
    const text = readFileSync(resolve(dir, f), 'utf8');
    if (new RegExp(`\\b(query|mutation)\\s+${op}\\b`).test(text)) return text;
  }
  throw new Error(`operation ${op} not found in lib/cil/documents/*.graphql`);
}

function demoEmail(demo) {
  const src = readFileSync(resolve(root, 'lib/auth/demo-customers.ts'), 'utf8');
  const m = new RegExp(`key: 'mcf-customer-${demo}', email: '([^']+)'`).exec(src);
  if (!m) throw new Error(`unknown demo customer ${demo}`);
  return m[1];
}

/** Drops every property named `token`, then refuses output that looks like a secret. */
export function sanitise(value, secrets) {
  const strip = (v) => {
    if (Array.isArray(v)) return v.map(strip);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'token').map(([k, x]) => [k, strip(x)]));
    return v;
  };
  const clean = strip(value);
  const text = JSON.stringify(clean);
  for (const needle of ['Bearer', 'eyJ', ...secrets.filter(Boolean)]) {
    if (text.includes(needle)) throw new Error(`refusing to write a fixture that contains "${needle === 'Bearer' || needle === 'eyJ' ? needle : 'a secret'}"`);
  }
  return clean;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.op) throw new Error('--op is required');
  const env = loadEnvLocal();
  const urls = liveUrls(env);
  const market = MARKETS[args.market ?? 'en-US'];
  if (!market) throw new Error('--market must be en-US or en-CA');
  const scope = args.scope ?? 'all';
  const identity = args.demo ? 'customer' : (args.identity ?? 'anonymous');
  const variables = args.vars ? JSON.parse(args.vars) : {};

  const anon = await post(`${urls.identity}/session`, { grant_type: 'anonymous', ...market });
  if (anon.status !== 200) throw new Error(`anonymous mint failed (${anon.status})`);
  let token = anon.json.token;
  if (identity === 'customer') {
    if (!args.demo) throw new Error('--identity customer needs --demo <key>');
    const password = env.DEMO_LOGIN_PASSWORD;
    if (!password) throw new Error('DEMO_LOGIN_PASSWORD missing in .env.local');
    const up = await post(`${urls.identity}/session`, { grant_type: 'password', email: demoEmail(args.demo), password, ...market }, token);
    if (up.status !== 200) throw new Error(`password grant failed (${up.status})`);
    token = up.json.token;
  }
  if (scope !== 'all') {
    const r = await post(`${urls.identity}/session/scope`, { storeKey: `mcf-brand-${scope}` }, token, 'PUT');
    if (r.status !== 200) throw new Error(`scope failed (${r.status})`);
  }

  const gql = await post(urls.graphql, { operationName: args.op, query: findDocument(args.op), variables }, token);
  if (gql.status !== 200 || gql.json.errors) throw new Error(`operation failed (${gql.status}) ${JSON.stringify(gql.json.errors?.map((e) => e.extensions?.code))}`);

  const fixture = sanitise(
    { request: { operationName: args.op, variables, scope, identity, ...(args.market ? { market: args.market } : {}) }, response: { data: gql.json.data } },
    [env.DEMO_LOGIN_PASSWORD],
  );
  // The market joins the key only when --market was given explicitly (a market-dependent fixture).
  const key = fixtureKey({ operationName: args.op, variables, scope, identity, market: args.market });
  const file = resolve(root, 'scripts/mock-cil/fixtures', `${key}.json`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(fixture, null, 2) + '\n');
  console.log(`wrote ${file.replace(root + '/', '')}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`record failed: ${e.message}`);
    process.exit(1);
  });
}
