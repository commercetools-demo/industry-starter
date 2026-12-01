import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '@/lib/errors';
import { CilError, CilSkip } from '@/lib/cil/errors';
import { withCilFallback } from '@/lib/cil/fallback';

let info: { mock: { calls: unknown[][] }; mockRestore(): void };
beforeEach(() => {
  vi.stubEnv('CIL_DOMAINS', 'catalog,lists');
  info = vi.spyOn(console, 'info').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  info.mockRestore();
});

describe('withCilFallback', () => {
  it('a switched-off domain runs legacy and never cil', async () => {
    const cil = vi.fn(async () => 'cil');
    const legacy = vi.fn(async () => 'legacy');
    await expect(withCilFallback('stores', cil, legacy)).resolves.toBe('legacy');
    expect(cil).not.toHaveBeenCalled();
  });

  it('a switched-on domain returns the cil answer', async () => {
    await expect(withCilFallback('catalog', async () => 'cil', async () => 'legacy')).resolves.toBe('cil');
  });

  it('a CilSkip runs legacy and logs the reason', async () => {
    const r = await withCilFallback('catalog', async () => { throw new CilSkip('unsupported_filter'); }, async () => 'legacy');
    expect(r).toBe('legacy');
    expect(JSON.parse(String(info.mock.calls[0][0]))).toEqual({ evt: 'cil_fallback', domain: 'catalog', reason: 'unsupported_filter' });
  });

  it('a read CilError runs legacy once', async () => {
    const legacy = vi.fn(async () => 'legacy');
    const r = await withCilFallback('lists', async () => { throw new CilError('timeout'); }, legacy);
    expect(r).toBe('legacy');
    expect(legacy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(info.mock.calls[0][0]))).toEqual({ evt: 'cil_fallback', domain: 'lists', reason: 'cil_error', kind: 'timeout' });
  });

  it('a write CilError throws upstream_unavailable and never runs legacy', async () => {
    const legacy = vi.fn(async () => 'legacy');
    const err = await withCilFallback('lists', async () => { throw new CilError('http', 500); }, legacy, { write: true }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect([err.code, err.status]).toEqual(['upstream_unavailable', 503]);
    expect(legacy).not.toHaveBeenCalled();
  });

  it('a non-CIL error is rethrown', async () => {
    const boom = new Error('boom');
    await expect(withCilFallback('lists', async () => { throw boom; }, async () => 'legacy')).rejects.toBe(boom);
  });
});
