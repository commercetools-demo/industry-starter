// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const jar = vi.hoisted(() => ({ store: new Map<string, string>() }));
const ct = vi.hoisted(() => ({ signIn: vi.fn(), createCustomer: vi.fn() }));
const identity = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  patchPresentment: vi.fn(),
  revokeSession: vi.fn(),
}));
vi.mock('@/lib/env', () => ({ getEnv: () => ({ SESSION_SECRET: 'a'.repeat(40), CTP_PROJECT_KEY: 'p' }) }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (n: string) => (jar.store.has(n) ? { name: n, value: jar.store.get(n) } : undefined) }),
}));
vi.mock('@/lib/ct/auth', () => ({ signIn: ct.signIn, createCustomer: ct.createCustomer }));
vi.mock('@/lib/cil/identity', () => identity);
vi.mock('@/lib/ct/channels', () => ({ getStoresForCountry: async () => [] }));
vi.mock('@/lib/ct/cart', () => ({ getOwnedCartForRebuild: async () => null, rebuildCart: vi.fn() }));
vi.mock('@/lib/ct/project', () => ({
  getMarkets: async () => [
    { locale: 'en-US', currency: 'USD', country: 'US', label: 'United States', collection: true, timeZone: 'x' },
    { locale: 'en-CA', currency: 'CAD', country: 'CA', label: 'Canada', collection: false, timeZone: 'x' },
  ],
}));

import { POST as login } from '@/app/api/auth/login/route';
import { POST as logout } from '@/app/api/auth/logout/route';
import { POST as register } from '@/app/api/auth/register/route';
import { PUT as putMarket } from '@/app/api/session/market/route';
import { CilError } from '@/lib/cil/errors';
import { SHOPPER_COOKIE, decodeShopperCookie, encodeShopperCookie } from '@/lib/cil/shopper-cookie';
import { resetRateLimits } from '@/lib/rate-limit';
import { SESSION_COOKIE, createSessionToken } from '@/lib/session';

const SECRET = 'a'.repeat(40);
const ctx = { params: Promise.resolve({}) };
const customer = { id: 'cust-1', email: 'qa@example.com', firstName: 'Qa', lastName: 'Tester', addresses: [] };
const US = { locale: 'en-US', currency: 'USD', country: 'US' };
const future = () => Math.floor(Date.now() / 1000) + 100_000;
const req = (path: string, method: string, body: unknown) =>
  new Request(`http://x${path}`, { method, body: JSON.stringify(body), headers: { 'x-forwarded-for': '9.9.9.2' } });
const cilCookie = (res: Response) => /malva-cil=([^;]*)/.exec(res.headers.get('set-cookie') ?? '')?.[1];

let logs: string[];
beforeEach(() => {
  jar.store.clear();
  resetRateLimits();
  vi.stubEnv('CIL_DOMAINS', 'session');
  vi.stubEnv('SESSION_SECRET', SECRET);
  for (const f of [ct.signIn, ct.createCustomer, identity.signInWithPassword, identity.patchPresentment, identity.revokeSession]) f.mockReset();
  identity.revokeSession.mockResolvedValue(undefined);
  ct.signIn.mockResolvedValue({ customer, cart: null });
  logs = [];
  for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' ')));
  }
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('login and demo login', () => {
  it('a successful sign-in also sets malva-cil', async () => {
    identity.signInWithPassword.mockResolvedValue({ token: 't1', exp: future(), identity: 'customer' });
    const res = await login(req('/api/auth/login', 'POST', { email: 'qa@example.com', password: 'pw-long-enough1' }), ctx);
    expect(res.status).toBe(200);
    expect(await decodeShopperCookie(cilCookie(res), SECRET)).toMatchObject({ token: 't1', cid: 'cust-1' });
  });
  it('a wrong password makes no CIL call', async () => {
    ct.signIn.mockRejectedValue({ statusCode: 400 });
    const res = await login(req('/api/auth/login', 'POST', { email: 'qa@example.com', password: 'bad' }), ctx);
    expect(res.status).toBe(401);
    expect(identity.signInWithPassword).not.toHaveBeenCalled();
  });
  it('sign-in succeeds with the same body when CIL is down', async () => {
    identity.signInWithPassword.mockRejectedValue(new CilError('network'));
    const down = await login(req('/api/auth/login', 'POST', { email: 'qa@example.com', password: 'pw-long-enough1' }), ctx);
    vi.stubEnv('CIL_DOMAINS', '');
    resetRateLimits();
    const off = await login(req('/api/auth/login', 'POST', { email: 'qa@example.com', password: 'pw-long-enough1' }), ctx);
    expect(down.status).toBe(200);
    expect(await down.text()).toBe(await off.text());
    expect(cilCookie(down)).toBeUndefined();
  });
  it('the password never appears in a log line', async () => {
    identity.signInWithPassword.mockRejectedValue(new CilError('timeout'));
    await login(req('/api/auth/login', 'POST', { email: 'qa@example.com', password: 'S3cret-pw-value' }), ctx);
    expect(logs.join('\n')).not.toContain('S3cret-pw-value');
    expect(logs.join('\n')).not.toContain('qa@example.com');
  });
});

describe('registration', () => {
  const body = { email: 'new@example.com', password: 'Str0ng-passw0rd!', firstName: 'N', lastName: 'U' };
  it('registration also sets malva-cil', async () => {
    ct.createCustomer.mockResolvedValue(undefined);
    identity.signInWithPassword.mockResolvedValue({ token: 't2', exp: future(), identity: 'customer' });
    const res = await register(req('/api/auth/register', 'POST', body), ctx);
    expect(res.status).toBe(201);
    expect(await decodeShopperCookie(cilCookie(res), SECRET)).toMatchObject({ token: 't2', cid: 'cust-1' });
  });
  it('a refused registration makes no CIL call', async () => {
    ct.createCustomer.mockRejectedValue({ statusCode: 400 });
    const res = await register(req('/api/auth/register', 'POST', body), ctx);
    expect(res.status).toBe(409);
    expect(identity.signInWithPassword).not.toHaveBeenCalled();
  });
});

describe('logout', () => {
  it('logout deletes malva-cil and revokes the session', async () => {
    jar.store.set(SHOPPER_COOKIE, await encodeShopperCookie({ v: 1, token: 'cil-tok', exp: future(), cid: 'cust-1', market: US }, SECRET));
    const res = await logout(req('/api/auth/logout', 'POST', {}), ctx);
    expect(res.status).toBe(200);
    expect(identity.revokeSession).toHaveBeenCalledWith('cil-tok');
    expect(res.headers.get('set-cookie')).toMatch(/malva-cil=;/);
  });
  it('logout succeeds when revoke fails', async () => {
    jar.store.set(SHOPPER_COOKIE, await encodeShopperCookie({ v: 1, token: 'cil-tok', exp: future(), cid: 'cust-1', market: US }, SECRET));
    identity.revokeSession.mockRejectedValue(new Error('boom'));
    expect((await logout(req('/api/auth/logout', 'POST', {}), ctx)).status).toBe(200);
  });
});

describe('market switch', () => {
  const seedSession = async () => jar.store.set(SESSION_COOKIE, await createSessionToken({ ...US, customerId: 'cust-1' }));
  it('a market switch patches the CIL presentment', async () => {
    await seedSession();
    jar.store.set(SHOPPER_COOKIE, await encodeShopperCookie({ v: 1, token: 'cil-tok', exp: future(), cid: 'cust-1', market: US }, SECRET));
    identity.patchPresentment.mockResolvedValue({ token: 'ca-tok', exp: future(), identity: 'customer' });
    const res = await putMarket(req('/api/session/market', 'PUT', { country: 'CA' }), ctx);
    expect(res.status).toBe(200);
    expect(identity.patchPresentment).toHaveBeenCalledWith('cil-tok', { locale: 'en-CA', currency: 'CAD', country: 'CA' });
    expect(await decodeShopperCookie(cilCookie(res), SECRET)).toMatchObject({ token: 'ca-tok', market: { locale: 'en-CA' } });
  });
  it('a market switch without malva-cil makes no CIL call', async () => {
    await seedSession();
    const res = await putMarket(req('/api/session/market', 'PUT', { country: 'CA' }), ctx);
    expect(res.status).toBe(200);
    expect(identity.patchPresentment).not.toHaveBeenCalled();
  });
  it('the cart carry-over answer is unchanged', async () => {
    await seedSession();
    const body = await (await putMarket(req('/api/session/market', 'PUT', { country: 'CA' }), ctx)).json();
    expect(body).toMatchObject({ country: 'CA', currency: 'CAD', cartCarriedOver: false, droppedLines: [], droppedCodes: [] });
  });
});
