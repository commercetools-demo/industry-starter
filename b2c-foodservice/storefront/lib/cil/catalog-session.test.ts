// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const identity = vi.hoisted(() => ({ mintAnonymous: vi.fn(), setStoreScope: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/cil/identity', () => identity);

import { CilError } from '@/lib/cil/errors';
import { getCatalogToken, resetCatalogSessionsForTest, withCatalogToken } from '@/lib/cil/catalog-session';

const US = { locale: 'en-US', currency: 'USD', country: 'US' };
const CA = { locale: 'en-CA', currency: 'CAD', country: 'CA' };
const NOW = 1_800_000_000;
const session = (token: string, life = 10_000) => ({ token, exp: NOW + life, identity: 'anonymous' as const });

beforeEach(() => {
  resetCatalogSessionsForTest();
  identity.mintAnonymous.mockReset();
  identity.setStoreScope.mockReset().mockImplementation(async (t: string, store: string) => session(`${t}@${store}`));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW * 1000);
});
afterEach(() => vi.useRealTimers());

describe('catalog sessions', () => {
  it('20 concurrent calls for one key mint once', async () => {
    identity.mintAnonymous.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 5));
      return session('t1');
    });
    const tokens = await Promise.all(Array.from({ length: 20 }, () => getCatalogToken('all', US)));
    expect(new Set(tokens)).toEqual(new Set(['t1']));
    expect(identity.mintAnonymous).toHaveBeenCalledTimes(1);
  });
  it('a brand scope mints then scopes to the brand Store', async () => {
    identity.mintAnonymous.mockResolvedValue(session('t1'));
    const token = await getCatalogToken('malva-drinks', US);
    expect(identity.setStoreScope).toHaveBeenCalledWith('t1', 'mcf-brand-malva-drinks');
    // The scope call returns a new token: that one, not the minted one, is what callers get.
    expect(token).toBe('t1@mcf-brand-malva-drinks');
  });
  it('the all scope is not scoped', async () => {
    identity.mintAnonymous.mockResolvedValue(session('t1'));
    await getCatalogToken('all', US);
    expect(identity.setStoreScope).not.toHaveBeenCalled();
  });
  it('a session is re-minted 600 s before expiry', async () => {
    identity.mintAnonymous.mockResolvedValueOnce(session('t1', 10_000)).mockResolvedValueOnce(session('t2', 20_000));
    expect(await getCatalogToken('all', US)).toBe('t1');
    vi.setSystemTime((NOW + 9_500) * 1000);
    expect(await getCatalogToken('all', US)).toBe('t2');
    expect(await getCatalogToken('all', US)).toBe('t2');
    expect(identity.mintAnonymous).toHaveBeenCalledTimes(2);
  });
  it('a session with time left is reused', async () => {
    identity.mintAnonymous.mockResolvedValue(session('t1', 10_000));
    await getCatalogToken('all', US);
    vi.setSystemTime((NOW + 5_000) * 1000);
    await getCatalogToken('all', US);
    expect(identity.mintAnonymous).toHaveBeenCalledTimes(1);
  });
  it('a failed mint is not cached', async () => {
    identity.mintAnonymous.mockRejectedValueOnce(new CilError('network')).mockResolvedValueOnce(session('t2'));
    await expect(getCatalogToken('all', US)).rejects.toBeInstanceOf(CilError);
    expect(await getCatalogToken('all', US)).toBe('t2');
  });
  it('an unauthenticated error re-mints and retries once', async () => {
    identity.mintAnonymous.mockResolvedValueOnce(session('old')).mockResolvedValueOnce(session('new'));
    const fn = vi.fn(async (t: string) => {
      if (t === 'old') throw new CilError('unauthenticated', 401);
      return `ok-${t}`;
    });
    expect(await withCatalogToken('all', US, fn)).toBe('ok-new');
    expect(fn).toHaveBeenCalledTimes(2);
  });
  it('other errors are not retried', async () => {
    identity.mintAnonymous.mockResolvedValue(session('t1'));
    const fn = vi.fn().mockRejectedValue(new CilError('http', 500));
    await expect(withCatalogToken('all', US, fn)).rejects.toMatchObject({ status: 500 });
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it('different markets use different sessions', async () => {
    identity.mintAnonymous.mockImplementation(async (m: typeof US) => session(`t-${m.country}`));
    expect(await getCatalogToken('all', US)).toBe('t-US');
    expect(await getCatalogToken('all', CA)).toBe('t-CA');
  });
});
