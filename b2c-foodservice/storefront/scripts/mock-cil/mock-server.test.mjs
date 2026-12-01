import { spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const PORT = 4391;
const BASE = `http://localhost:${PORT}/p/main`;
let proc;

const call = async (path, method, body, token) => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => null) };
};
const gql = (token, operationName, variables = {}) => call('/graphql', 'POST', { operationName, query: 'x', variables }, token);

beforeAll(async () => {
  proc = spawn('node', ['scripts/mock-cil-server.mjs', String(PORT)], { env: { ...process.env, MOCK_CIL_PASSWORD: 'pw' }, stdio: 'pipe' });
  await new Promise((ok, fail) => {
    proc.stdout.on('data', (d) => String(d).includes('mock CIL server') && ok());
    proc.on('error', fail);
    setTimeout(() => fail(new Error('mock server did not start')), 5000);
  });
});
afterAll(() => proc?.kill());

describe('mock CIL server', () => {
  it('serves the fixture for the session market and logs the calls', async () => {
    await fetch(`http://localhost:${PORT}/__mock/reset`, { method: 'POST' });
    const ca = (await call('/session', 'POST', { grant_type: 'anonymous', locale: 'en-CA', currency: 'CAD', country: 'CA' })).json;
    expect(ca.token).toMatch(/^mock\.anonymous\.\d+$/);
    expect(ca.expires_in).toBe(10799);
    const r = await gql(ca.token, 'CilViewer');
    expect(r.json.data.viewer.currency).toBe('CAD');
    const calls = await (await fetch(`http://localhost:${PORT}/__mock/calls`)).json();
    expect(calls.map((c) => c.kind)).toEqual(['identity', 'graphql']);
    expect(calls[1].operationName).toBe('CilViewer');
  });

  it('the password grant needs the anonymous bearer and a demo email', async () => {
    const market = { locale: 'en-US', currency: 'USD', country: 'US' };
    const anon = (await call('/session', 'POST', { grant_type: 'anonymous', ...market })).json;
    expect((await call('/session', 'POST', { grant_type: 'password', email: 'noah.patel@example.com', password: 'pw', ...market })).status).toBe(401);
    expect((await call('/session', 'POST', { grant_type: 'password', email: 'noah.patel@example.com', password: 'bad', ...market }, anon.token)).status).toBe(401);
    const ok = await call('/session', 'POST', { grant_type: 'password', email: 'noah.patel@example.com', password: 'pw', ...market }, anon.token);
    expect(ok.json.identity).toBe('customer');
    expect(ok.json.expires_in).toBe(172799);
  });

  it('an operation without a fixture answers MOCK_NO_FIXTURE', async () => {
    const anon = (await call('/session', 'POST', { grant_type: 'anonymous', locale: 'en-US', currency: 'USD', country: 'US' })).json;
    const r = await gql(anon.token, 'CilNothingRecorded');
    expect(r.json.errors[0].extensions.code).toBe('MOCK_NO_FIXTURE');
  });

  it('an unknown token is unauthenticated', async () => {
    expect((await gql('nope', 'CilViewer')).status).toBe(401);
  });
});
