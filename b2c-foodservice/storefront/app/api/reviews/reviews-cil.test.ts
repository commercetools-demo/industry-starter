// @vitest-environment node
// X7-02: the public review page through CIL equals the lib/ct page. Both sources are mocked with the same reviews.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const PID = '3f1c2a9e-7a1b-4c53-9d0e-1a2b3c4d5e6f';
const m = vi.hoisted(() => ({ cil: vi.fn(), ct: vi.fn(), mine: vi.fn() }));
vi.mock('@/lib/env', () => ({ getEnv: () => ({ SESSION_SECRET: 'a'.repeat(40) }) }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('@/lib/ct/reviews', () => ({ listProductReviews: m.ct, findMyReview: m.mine, listMyReviews: vi.fn(), getReviewProducts: vi.fn(), productExists: vi.fn(), createReview: vi.fn() }));
vi.mock('@/lib/cil/reviews', () => ({ listProductReviewsViaCil: m.cil }));

import { GET } from '@/app/api/reviews/route';
import { CilError } from '@/lib/cil/errors';

const review = (n: number) => ({
  id: `r${n}`, version: 1, createdAt: `2026-10-0${n}T10:00:00.000Z`, rating: 5 - (n % 3), title: `T${n}`, text: 'Nice', authorName: 'Maya O.', locale: 'en-US',
  customer: { typeId: 'customer', id: 'secret-customer' }, target: { typeId: 'product', id: PID },
});
const all = Array.from({ length: 7 }, (_, i) => review(i + 1));
const page = (n: number) => ({ results: all.slice(n * 5, n * 5 + 5), total: all.length });
const call = (qs: string) => GET(new Request(`http://x/api/reviews?productId=${PID}${qs}`), { params: Promise.resolve({}) });

beforeEach(() => {
  vi.stubEnv('CIL_DOMAINS', 'reviews');
  for (const f of Object.values(m)) f.mockReset();
  m.cil.mockImplementation(async ({ page: p }: { page: number }) => page(p));
  m.ct.mockImplementation(async ({ page: p }: { page: number }) => page(p));
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

describe('GET /api/reviews through CIL', () => {
  it.each([0, 1])('the CIL review page equals the lib/ct review page for page %i', async (p) => {
    const viaCil = await (await call(`&page=${p}`)).json();
    vi.stubEnv('CIL_DOMAINS', '');
    expect(await (await call(`&page=${p}`)).json()).toEqual(viaCil);
    expect(m.cil).toHaveBeenCalledTimes(1);
  });
  it.each(['newest', 'highest', 'lowest'])('the %s sort is passed to the source unchanged', async (sort) => {
    await call(`&sort=${sort}`);
    expect(m.cil).toHaveBeenCalledWith({ productId: PID, sort, page: 0 });
  });
  it('a CIL review answer carries no email and no customer id', async () => {
    const body = await (await call('')).json();
    expect(Object.keys(body.reviews[0]).sort()).toEqual(['authorName', 'createdAt', 'id', 'locale', 'rating', 'text', 'title', 'verifiedPurchase']);
    expect(JSON.stringify(body)).not.toContain('secret-customer');
  });
  it('with reviews off no CIL call is made', async () => {
    vi.stubEnv('CIL_DOMAINS', 'catalog');
    await call('');
    expect(m.cil).not.toHaveBeenCalled();
  });
  it('a CIL error falls back to lib/ct', async () => {
    m.cil.mockRejectedValue(new CilError('timeout'));
    const res = await call('');
    expect(res.status).toBe(200);
    expect(m.ct).toHaveBeenCalledTimes(1);
  });
});
