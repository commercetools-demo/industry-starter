// @vitest-environment node
import { NextResponse } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const jar = vi.hoisted(() => ({ store: new Map<string, string>() }));
const identity = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  patchPresentment: vi.fn(),
  revokeSession: vi.fn(),
}));
vi.mock('@/lib/env', () => ({ getEnv: () => ({ SESSION_SECRET: 'a'.repeat(40), CTP_PROJECT_KEY: 'p' }) }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (n: string) => (jar.store.has(n) ? { name: n, value: jar.store.get(n) } : undefined) }),
}));
vi.mock('@/lib/cil/identity', () => identity);

import { CilError } from '@/lib/cil/errors';
import { endShopperSession, getShopperToken, renewShopperSession, startShopperSession, syncShopperMarket } from '@/lib/cil/shopper';
import { SHOPPER_COOKIE, decodeShopperCookie, encodeShopperCookie } from '@/lib/cil/shopper-cookie';
import { SESSION_COOKIE, createSessionToken, type Session } from '@/lib/session';

const SECRET = 'a'.repeat(40);
const US = { locale: 'en-US', currency: 'USD', country: 'US' };
const CA = { locale: 'en-CA', currency: 'CAD', country: 'CA' };
const future = () => Math.floor(Date.now() / 1000) + 100_000;

async function seedSession(s: Partial<Session>) {
  jar.store.set(SESSION_COOKIE, await createSessionToken({ ...US, ...s }));
}
async function seedCil(over: Partial<{ cid: string; exp: number; token: string }> = {}) {
  jar.store.set(SHOPPER_COOKIE, await encodeShopperCookie({ v: 1, token: 'cil-tok', exp: future(), cid: 'u1', market: US, ...over }, SECRET));
}
const cookieOf = (res: NextResponse) => res.cookies.get(SHOPPER_COOKIE);

beforeEach(() => {
  jar.store.clear();
  vi.stubEnv('CIL_DOMAINS', 'session');
  vi.stubEnv('SESSION_SECRET', SECRET);
  identity.signInWithPassword.mockReset();
  identity.patchPresentment.mockReset();
  identity.revokeSession.mockReset().mockResolvedValue(undefined);
  vi.spyOn(console, 'info').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('getShopperToken', () => {
  it('a guest gets CilSkip no_session', async () => {
    await seedSession({});
    await expect(getShopperToken()).rejects.toMatchObject({ reason: 'no_session' });
  });
  it('the session domain switched off gives CilSkip no_session', async () => {
    vi.stubEnv('CIL_DOMAINS', '');
    await seedSession({ customerId: 'u1' });
    await seedCil();
    await expect(getShopperToken()).rejects.toMatchObject({ reason: 'no_session' });
  });
  it('a missing cookie gives CilSkip no_session', async () => {
    await seedSession({ customerId: 'u1' });
    await expect(getShopperToken()).rejects.toMatchObject({ reason: 'no_session' });
  });
  it('a cookie for another customer gives CilSkip other_customer', async () => {
    await seedSession({ customerId: 'u2' });
    await seedCil({ cid: 'u1' });
    await expect(getShopperToken()).rejects.toMatchObject({ reason: 'other_customer' });
  });
  it('an expired cookie gives CilSkip expired', async () => {
    await seedSession({ customerId: 'u1' });
    await seedCil({ exp: 10 });
    await expect(getShopperToken()).rejects.toMatchObject({ reason: 'expired' });
  });
  it('a valid cookie returns its token', async () => {
    await seedSession({ customerId: 'u1' });
    await seedCil();
    await expect(getShopperToken()).resolves.toBe('cil-tok');
  });
});

describe('startShopperSession', () => {
  it('sets malva-cil with cid and market', async () => {
    identity.signInWithPassword.mockResolvedValue({ token: 't1', exp: future(), identity: 'customer' });
    const res = await startShopperSession(NextResponse.json({}), { email: 'e@x.com', password: 'pw', customerId: 'u1', market: US });
    const c = await decodeShopperCookie(cookieOf(res)?.value, SECRET);
    expect(c).toMatchObject({ token: 't1', cid: 'u1', market: US });
  });
  it('sets nothing and does not throw when CIL fails', async () => {
    identity.signInWithPassword.mockRejectedValue(new CilError('timeout'));
    const res = await startShopperSession(NextResponse.json({}), { email: 'e@x.com', password: 'pw', customerId: 'u1', market: US });
    expect(cookieOf(res)).toBeUndefined();
  });
  it('makes no CIL call when the session domain is off', async () => {
    vi.stubEnv('CIL_DOMAINS', '');
    await startShopperSession(NextResponse.json({}), { email: 'e@x.com', password: 'pw', customerId: 'u1', market: US });
    expect(identity.signInWithPassword).not.toHaveBeenCalled();
  });
});

describe('endShopperSession', () => {
  it('revokes and deletes the cookie even when revoke fails', async () => {
    await seedCil();
    identity.revokeSession.mockRejectedValue(new Error('boom'));
    const res = await endShopperSession(NextResponse.json({}));
    expect(identity.revokeSession).toHaveBeenCalledWith('cil-tok');
    expect(cookieOf(res)?.value).toBe('');
  });
});

describe('syncShopperMarket', () => {
  it('patches presentment and rewrites the market (with the returned new token)', async () => {
    await seedCil();
    identity.patchPresentment.mockResolvedValue({ token: 'new-tok', exp: future(), identity: 'customer' });
    const res = await syncShopperMarket(NextResponse.json({}), CA);
    expect(identity.patchPresentment).toHaveBeenCalledWith('cil-tok', CA);
    expect(await decodeShopperCookie(cookieOf(res)?.value, SECRET)).toMatchObject({ token: 'new-tok', market: CA, cid: 'u1' });
  });
  it('deletes the cookie when the patch fails', async () => {
    await seedCil();
    identity.patchPresentment.mockRejectedValue(new CilError('http', 500));
    const res = await syncShopperMarket(NextResponse.json({}), CA);
    expect(cookieOf(res)?.value).toBe('');
  });
  it('makes no CIL call without a cookie', async () => {
    await syncShopperMarket(NextResponse.json({}), CA);
    expect(identity.patchPresentment).not.toHaveBeenCalled();
  });
});

describe('renewShopperSession', () => {
  it('signs in again with the new password and rewrites the cookie', async () => {
    identity.signInWithPassword.mockResolvedValue({ token: 't9', exp: future(), identity: 'customer' });
    const res = await renewShopperSession(NextResponse.json({}), { email: 'e@x.com', password: 'new', customerId: 'u1', market: US });
    expect(await decodeShopperCookie(cookieOf(res)?.value, SECRET)).toMatchObject({ token: 't9', cid: 'u1' });
  });
  it('deletes the stale cookie when CIL fails', async () => {
    identity.signInWithPassword.mockRejectedValue(new CilError('timeout'));
    const res = await renewShopperSession(NextResponse.json({}), { email: 'e@x.com', password: 'new', customerId: 'u1', market: US });
    expect(cookieOf(res)?.value).toBe('');
  });
});
