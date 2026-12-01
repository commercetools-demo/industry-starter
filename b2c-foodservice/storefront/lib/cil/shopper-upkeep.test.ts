// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const identity = vi.hoisted(() => ({ refreshSession: vi.fn(), patchPresentment: vi.fn() }));
vi.mock('@/lib/cil/identity', () => identity);

import { CilError } from '@/lib/cil/errors';
import { encodeShopperCookie } from '@/lib/cil/shopper-cookie';
import { upkeepShopperCookie } from '@/lib/cil/shopper-upkeep';

const SECRET = 's'.repeat(40);
const US = { locale: 'en-US', currency: 'USD', country: 'US' };
const CA = { locale: 'en-CA', currency: 'CAD', country: 'CA' };
const NOW = 1_000_000;

async function run(over: { exp?: number; cid?: string; sessionCustomerId?: string | undefined; urlMarket?: typeof US; timeoutMs?: number } = {}) {
  const cookieValue = await encodeShopperCookie({ v: 1, token: 'old', exp: over.exp ?? NOW + 150_000, cid: over.cid ?? 'u1', market: US }, SECRET);
  return upkeepShopperCookie({
    cookieValue,
    secret: SECRET,
    sessionCustomerId: 'sessionCustomerId' in over ? over.sessionCustomerId : 'u1',
    urlMarket: over.urlMarket ?? US,
    nowSeconds: NOW,
    timeoutMs: over.timeoutMs,
  });
}

beforeEach(() => {
  identity.refreshSession.mockReset();
  identity.patchPresentment.mockReset();
});
afterEach(() => vi.useRealTimers());

describe('upkeepShopperCookie', () => {
  it('no CIL call when the token is not due and the market matches', async () => {
    expect(await run()).toBeNull();
    expect(identity.refreshSession).not.toHaveBeenCalled();
    expect(identity.patchPresentment).not.toHaveBeenCalled();
  });
  it('a missing cookie does nothing', async () => {
    expect(await upkeepShopperCookie({ cookieValue: undefined, secret: SECRET, sessionCustomerId: 'u1', urlMarket: US })).toBeNull();
  });
  it('a due token is refreshed', async () => {
    identity.refreshSession.mockResolvedValue({ token: 'new', exp: NOW + 172_800, identity: 'customer' });
    const r = await run({ exp: NOW + 100 });
    expect(identity.refreshSession).toHaveBeenCalledWith('old');
    expect(r?.set).toMatchObject({ token: 'new', exp: NOW + 172_800, cid: 'u1' });
  });
  it('an unauthenticated refresh deletes the cookie', async () => {
    identity.refreshSession.mockRejectedValue(new CilError('unauthenticated', 401));
    expect(await run({ exp: NOW + 100 })).toEqual({ delete: true });
  });
  it('a network error on refresh keeps the cookie', async () => {
    identity.refreshSession.mockRejectedValue(new CilError('network'));
    expect(await run({ exp: NOW + 100 })).toBeNull();
  });
  it('a market mismatch patches presentment and stores the returned token', async () => {
    identity.patchPresentment.mockResolvedValue({ token: 'patched', exp: NOW + 172_000, identity: 'customer' });
    const r = await run({ urlMarket: CA });
    expect(identity.patchPresentment).toHaveBeenCalledWith('old', CA);
    expect(r?.set).toMatchObject({ token: 'patched', market: CA });
  });
  it('a failed patch deletes the cookie', async () => {
    identity.patchPresentment.mockRejectedValue(new CilError('http', 500));
    expect(await run({ urlMarket: CA })).toEqual({ delete: true });
  });
  it('refresh first, then patch with the new token', async () => {
    identity.refreshSession.mockResolvedValue({ token: 'new', exp: NOW + 172_800, identity: 'customer' });
    identity.patchPresentment.mockResolvedValue({ token: 'new2', exp: NOW + 172_700, identity: 'customer' });
    const r = await run({ exp: NOW + 100, urlMarket: CA });
    expect(identity.patchPresentment).toHaveBeenCalledWith('new', CA);
    expect(r?.set?.token).toBe('new2');
  });
  it('a cookie for another customer is deleted without a CIL call', async () => {
    expect(await run({ cid: 'u1', sessionCustomerId: 'u2' })).toEqual({ delete: true });
    expect(await run({ sessionCustomerId: undefined })).toEqual({ delete: true });
    expect(identity.refreshSession).not.toHaveBeenCalled();
  });
  it('a refresh slower than 2500 ms is abandoned', async () => {
    identity.refreshSession.mockReturnValue(new Promise(() => {}));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const p = run({ exp: NOW + 100 });
    // Cookie signing is real async work: wait until upkeep has reached the refresh call, then let 2.6 s pass.
    await vi.waitFor(() => expect(identity.refreshSession).toHaveBeenCalled(), { interval: 5 });
    await vi.advanceTimersByTimeAsync(2600);
    expect(await p).toBeNull();
  });
});
