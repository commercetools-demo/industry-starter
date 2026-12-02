// @vitest-environment node
// X5-02 and X5-03: the profile name change and the password change through CIL. Every CIL and lib/ct function is mocked.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const jar = vi.hoisted(() => ({ store: new Map<string, string>() }));
const ct = vi.hoisted(() => ({ getProfile: vi.fn(), updateProfile: vi.fn(), changePassword: vi.fn(), isInvalidCurrentPassword: vi.fn() }));
const cil = vi.hoisted(() => ({ updateNameViaCil: vi.fn(), changePasswordViaCil: vi.fn() }));
const shopper = vi.hoisted(() => ({ renewShopperSession: vi.fn() }));
vi.mock('@/lib/env', () => ({ getEnv: () => ({ SESSION_SECRET: 'a'.repeat(40) }) }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => (jar.store.has(name) ? { name, value: jar.store.get(name) } : undefined) }),
}));
vi.mock('@/lib/ct/customer', () => ct);
vi.mock('@/lib/cil/account', () => cil);
vi.mock('@/lib/cil/shopper', () => shopper);

import { POST as PASSWORD } from '@/app/api/account/password/route';
import { PATCH } from '@/app/api/account/profile/route';
import { CilError, CilSkip, CilUserError, userErrorToApp } from '@/lib/cil/errors';
import { resetRateLimits } from '@/lib/rate-limit';
import { SESSION_COOKIE, createSessionToken, verifySessionToken } from '@/lib/session';

const ctx = { params: Promise.resolve({}) };
const req = (url: string, method: string, body?: unknown) => new Request(`http://x${url}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const PROFILE = { firstName: 'Mia', lastName: 'Okonkwo', email: 'maya@example.com', phone: null, defaultShippingAddressId: 'a1' };
const GOOD = 'Sup3r-secret-Pass!';
const info = vi.spyOn(console, 'info');

beforeEach(async () => {
  vi.stubEnv('CIL_DOMAINS', 'session,account');
  jar.store.clear();
  resetRateLimits();
  for (const f of [...Object.values(ct), ...Object.values(cil), ...Object.values(shopper)]) f.mockReset();
  ct.isInvalidCurrentPassword.mockReturnValue(false);
  ct.getProfile.mockResolvedValue(PROFILE);
  ct.updateProfile.mockResolvedValue(PROFILE);
  shopper.renewShopperSession.mockImplementation(async (res: Response) => res);
  info.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  jar.store.set(SESSION_COOKIE, await createSessionToken({ customerId: 'c1', customerEmail: 'maya@example.com', customerFirstName: 'Maya', locale: 'en-US', currency: 'USD', country: 'US' }));
});

describe('PATCH /api/account/profile through CIL', () => {
  it('a name-only PATCH updates through CIL and answers the profile read as today', async () => {
    const res = await PATCH(req('/api/account/profile', 'PATCH', { firstName: 'Mia' }), ctx);
    expect(res.status).toBe(200);
    expect(cil.updateNameViaCil).toHaveBeenCalledWith({ firstName: 'Mia', lastName: undefined });
    expect(ct.updateProfile).not.toHaveBeenCalled();
    expect((await res.json()).profile).toEqual(PROFILE);
  });
  it('a PATCH with phone runs entirely on lib/ct', async () => {
    await PATCH(req('/api/account/profile', 'PATCH', { firstName: 'Mia', phone: '+1 555 010 2000' }), ctx);
    expect(cil.updateNameViaCil).not.toHaveBeenCalled();
    expect(ct.updateProfile).toHaveBeenCalledOnce();
  });
  it('a PATCH with defaultShippingAddressId runs entirely on lib/ct', async () => {
    await PATCH(req('/api/account/profile', 'PATCH', { defaultShippingAddressId: 'a1' }), ctx);
    expect(cil.updateNameViaCil).not.toHaveBeenCalled();
    expect(ct.updateProfile).toHaveBeenCalledOnce();
  });
  it('validation errors answer before any CIL call', async () => {
    const res = await PATCH(req('/api/account/profile', 'PATCH', { firstName: '' }), ctx);
    expect(res.status).toBe(422);
    expect(cil.updateNameViaCil).not.toHaveBeenCalled();
  });
  it('the session cookie follows the new name', async () => {
    const res = await PATCH(req('/api/account/profile', 'PATCH', { firstName: 'Mia' }), ctx);
    const token = /malva-session=([^;]+)/.exec(res.headers.get('set-cookie') ?? '')?.[1];
    expect(await verifySessionToken(token)).toMatchObject({ customerFirstName: 'Mia' });
  });
  it('without a CIL session the PATCH uses lib/ct', async () => {
    cil.updateNameViaCil.mockRejectedValue(new CilSkip('no_session'));
    const res = await PATCH(req('/api/account/profile', 'PATCH', { firstName: 'Mia' }), ctx);
    expect(res.status).toBe(200);
    expect(ct.updateProfile).toHaveBeenCalledWith('c1', { firstName: 'Mia' });
  });
  it('a CIL error answers 503 and never runs lib/ct', async () => {
    cil.updateNameViaCil.mockRejectedValue(new CilError('timeout'));
    const res = await PATCH(req('/api/account/profile', 'PATCH', { firstName: 'Mia' }), ctx);
    expect(res.status).toBe(503);
    expect(ct.updateProfile).not.toHaveBeenCalled();
  });
  it('with the account domain off everything stays on lib/ct', async () => {
    vi.stubEnv('CIL_DOMAINS', 'session');
    await PATCH(req('/api/account/profile', 'PATCH', { firstName: 'Mia' }), ctx);
    expect(cil.updateNameViaCil).not.toHaveBeenCalled();
    expect(ct.updateProfile).toHaveBeenCalledOnce();
  });
});

describe('POST /api/account/password through CIL', () => {
  const post = (body: unknown = { currentPassword: 'old-pass-1A!', newPassword: GOOD }) => PASSWORD(req('/api/account/password', 'POST', body), ctx);

  it('a password change goes through CIL', async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(cil.changePasswordViaCil).toHaveBeenCalledWith('old-pass-1A!', GOOD);
    expect(ct.changePassword).not.toHaveBeenCalled();
  });
  it('after a password change the shopper keeps a CIL session', async () => {
    await post();
    expect(shopper.renewShopperSession).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ email: 'maya@example.com', password: GOOD, customerId: 'c1' }));
  });
  it('a wrong current password answers as today', async () => {
    cil.changePasswordViaCil.mockRejectedValue(userErrorToApp('INVALID_CURRENT_PASSWORD'));
    const res = await post();
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('current_password_invalid');
    expect(shopper.renewShopperSession).not.toHaveBeenCalled();
    expect(userErrorToApp('INVALID_CURRENT_PASSWORD')).toBeInstanceOf(CilUserError);
  });
  it('the rate limit applies before CIL', async () => {
    cil.changePasswordViaCil.mockRejectedValue(userErrorToApp('INVALID_CURRENT_PASSWORD'));
    for (let i = 0; i < 5; i++) await post();
    cil.changePasswordViaCil.mockClear();
    const res = await post();
    expect(res.status).toBe(429);
    expect(cil.changePasswordViaCil).not.toHaveBeenCalled();
  });
  it('the policy check answers before CIL', async () => {
    const res = await post({ currentPassword: 'old-pass-1A!', newPassword: 'short' });
    expect(res.status).toBe(422);
    expect(cil.changePasswordViaCil).not.toHaveBeenCalled();
  });
  it('without a CIL session the change uses lib/ct', async () => {
    cil.changePasswordViaCil.mockRejectedValue(new CilSkip('no_session'));
    const res = await post();
    expect(res.status).toBe(200);
    expect(ct.changePassword).toHaveBeenCalledWith('c1', 'old-pass-1A!', GOOD);
  });
  it('a CIL error answers 503 and never runs lib/ct', async () => {
    cil.changePasswordViaCil.mockRejectedValue(new CilError('http', 500));
    const res = await post();
    expect(res.status).toBe(503);
    expect(ct.changePassword).not.toHaveBeenCalled();
  });
  it('no password appears in a log line', async () => {
    cil.changePasswordViaCil.mockRejectedValue(new CilError('http', 500));
    await post();
    const logged = JSON.stringify([...info.mock.calls, ...(console.error as unknown as { mock: { calls: unknown[] } }).mock.calls]);
    expect(logged).not.toContain(GOOD);
    expect(logged).not.toContain('old-pass-1A!');
  });
});
