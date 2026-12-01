// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
// Local stand-in for the Commerce Integration Layer identity and GraphQL hosts (workstream X0). It serves recorded fixtures from
// scripts/mock-cil/fixtures/<OperationName>/<hash>.json (or default.json for the operation), keyed by scripts/mock-cil/fixture-key.mjs.
//
//   node scripts/mock-cil-server.mjs [port]        (default 4020, or MOCK_CIL_PORT; plain HTTP)
//   CIL_PROJECT_KEY=<CTP_PROJECT_KEY> CIL_AUTH_URL=http://localhost:4020/<key>/main \
//     CIL_GRAPHQL_URL=http://localhost:4020/<key>/main/graphql CIL_DOMAINS=... npm run dev
//
// Identity: POST /session (anonymous; password with a Bearer token; refresh), PATCH /session, PUT /session/scope, DELETE /session.
// Tokens are `mock.<identity>.<n>`. The password grant accepts the demo customers' emails (lib/auth/demo-customers.ts) with the
// password in MOCK_CIL_PASSWORD (default `mock-password`). Introspection: GET /__mock/calls, POST /__mock/reset.
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixtureKey } from './mock-cil/fixture-key.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURES = resolve(here, 'mock-cil/fixtures');
const PORT = Number(process.argv[2] ?? process.env.MOCK_CIL_PORT ?? 4020);
const PASSWORD = process.env.MOCK_CIL_PASSWORD ?? 'mock-password';
const DEMO_EMAILS = new Set(
  [...readFileSync(resolve(here, '../lib/auth/demo-customers.ts'), 'utf8').matchAll(/email: '([^']+)'/g)].map((m) => m[1]),
);

const sessions = new Map(); // token -> { identity, scope, market }
const calls = [];
let counter = 0;

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};
const readBody = (req) =>
  new Promise((ok) => {
    let s = '';
    req.on('data', (c) => (s += c));
    req.on('end', () => {
      try {
        ok(s ? JSON.parse(s) : {});
      } catch {
        ok({});
      }
    });
  });
const bearer = (req) => /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];

function mint(identity, market) {
  const token = `mock.${identity}.${++counter}`;
  sessions.set(token, { identity, scope: 'all', market });
  return { token, expires_in: identity === 'customer' ? 172799 : 10799, identity };
}

/** `mcf-brand-malva-coffee` becomes the fixture scope `malva-coffee`. */
const scopeOfStore = (storeKey) => String(storeKey).replace(/^mcf-brand-/, '');

function loadFixture(operationName, keys) {
  for (const file of [...keys.map((k) => join(FIXTURES, `${k}.json`)), join(FIXTURES, operationName, 'default.json')]) {
    if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  }
  return null;
}

async function identity(req, res, path) {
  const body = await readBody(req);
  const token = bearer(req);
  calls.push({ kind: 'identity', path, method: req.method });
  const market = { locale: body.locale, currency: body.currency, country: body.country };
  if (path === '/session' && req.method === 'POST') {
    if (body.grant_type === 'anonymous') return send(res, 200, mint('anonymous', market));
    if (body.grant_type === 'password') {
      if (!token || !sessions.has(token)) return send(res, 401, { error: 'unauthenticated' });
      if (!DEMO_EMAILS.has(body.email) || body.password !== PASSWORD) return send(res, 401, { error: 'invalid_credentials' });
      const s = mint('customer', market);
      sessions.get(s.token).email = body.email;
      return send(res, 200, s);
    }
    if (body.grant_type === 'refresh') {
      const old = token && sessions.get(token);
      if (!old) return send(res, 401, { error: 'unauthenticated' });
      return send(res, 200, mint(old.identity, old.market));
    }
    return send(res, 400, { error: 'bad_grant' });
  }
  const s = token && sessions.get(token);
  if (!s) return send(res, 401, { error: 'unauthenticated' });
  if (path === '/session' && req.method === 'PATCH') {
    s.market = market;
    return send(res, 200, { ok: true });
  }
  if (path === '/session' && req.method === 'DELETE') {
    sessions.delete(token);
    return send(res, 204, {});
  }
  if (path === '/session/scope' && req.method === 'PUT') {
    s.scope = scopeOfStore(body.storeKey);
    return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: 'not_found' });
}

async function graphql(req, res) {
  const body = await readBody(req);
  const token = bearer(req);
  const s = token && sessions.get(token);
  calls.push({ kind: 'graphql', operationName: body.operationName, path: '/graphql', method: req.method });
  if (!s) return send(res, 401, { errors: [{ message: 'unauthenticated', extensions: { code: 'UNAUTHENTICATED' } }] });
  const parts = { operationName: body.operationName, variables: body.variables, scope: s.scope, identity: s.identity };
  const fx = loadFixture(body.operationName, [fixtureKey({ ...parts, market: s.market?.locale }), fixtureKey(parts)]);
  if (!fx) {
    return send(res, 200, {
      errors: [{ message: `no fixture for ${body.operationName}`, extensions: { code: 'MOCK_NO_FIXTURE' } }],
    });
  }
  return send(res, 200, fx.response);
}

createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  if (path === '/__mock/calls') return send(res, 200, calls);
  if (path === '/__mock/reset' && req.method === 'POST') {
    calls.length = 0;
    sessions.clear();
    counter = 0;
    return send(res, 200, { ok: true });
  }
  if (path.endsWith('/graphql')) return graphql(req, res);
  const m = /(\/session(?:\/scope)?)$/.exec(path);
  if (m) return identity(req, res, m[1]);
  return send(res, 404, { error: 'not_found' });
}).listen(PORT, () => console.log(`mock CIL server on http://localhost:${PORT}`));
