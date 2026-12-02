// @vitest-environment node
// X7-05: the subscription routes with the `subscriptions` domain on. Both sources are mocked.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CilSkip } from '@/lib/cil/errors';

const SID = '3f1c2a9e-7a1b-4c53-9d0e-1a2b3c4d5e6f';
const m = vi.hoisted(() => ({ cilList: vi.fn(), cilOne: vi.fn(), ctList: vi.fn(), ctOne: vi.fn(), ctApply: vi.fn(), pending: vi.fn(), map: vi.fn() }));
const jar = vi.hoisted(() => ({ store: new Map<string, string>() }));
vi.mock('@/lib/env', () => ({ getEnv: () => ({ SESSION_SECRET: 'a'.repeat(40) }) }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (n: string) => (jar.store.has(n) ? { name: n, value: jar.store.get(n) } : undefined) }) }));
vi.mock('@/lib/cil/subscriptions', () => ({ listSubscriptionsViaCil: m.cilList, getSubscriptionViaCil: m.cilOne }));
vi.mock('@/lib/ct/recurring-orders', () => ({ listRecurringOrders: m.ctList, getRecurringOrder: m.ctOne, applyRecurringAction: m.ctApply, listPendingSubscriptions: m.pending }));
vi.mock('@/lib/mappers/recurring-order', () => ({ mapRecurringOrder: m.map }));

import { GET as LIST } from '@/app/api/recurring-orders/route';
import { PUT } from '@/app/api/recurring-orders/[id]/route';
import { GET as ONE } from '@/app/api/recurring-orders/[id]/route';
import { SESSION_COOKIE, createSessionToken } from '@/lib/session';

const ctx = { params: Promise.resolve({ id: SID }) };

beforeEach(async () => {
  vi.stubEnv('CIL_DOMAINS', 'subscriptions');
  for (const f of Object.values(m)) f.mockReset();
  m.cilList.mockResolvedValue([{ id: 's1', originOrderId: 'o1' }]);
  m.ctList.mockResolvedValue([{ id: 's1' }]);
  m.map.mockImplementation((r: { id: string }) => ({ id: r.id, originOrderId: 'o1' }));
  m.pending.mockResolvedValue([]);
  m.cilOne.mockResolvedValue({ id: SID });
  m.ctOne.mockResolvedValue({ id: SID });
  m.ctApply.mockResolvedValue({ id: SID });
  vi.spyOn(console, 'info').mockImplementation(() => {});
  jar.store.set(SESSION_COOKIE, await createSessionToken({ customerId: 'c1', locale: 'en-US', currency: 'USD', country: 'US' }));
});
const list = () => LIST(new Request('http://x/api/recurring-orders'), { params: Promise.resolve({}) });

describe('subscription routes through CIL', () => {
  it('the list comes from CIL and matches the lib/ct answer', async () => {
    const viaCil = await (await list()).json();
    vi.stubEnv('CIL_DOMAINS', '');
    expect(await (await list()).json()).toEqual(viaCil);
    expect(m.cilList).toHaveBeenCalledTimes(1);
  });
  it('without a CIL session the list uses lib/ct', async () => {
    m.cilList.mockRejectedValue(new CilSkip('no_session'));
    expect((await list()).status).toBe(200);
    expect(m.ctList).toHaveBeenCalledWith('c1');
  });
  it('GET [id] comes from CIL', async () => {
    await ONE(new Request('http://x'), ctx);
    expect(m.cilOne).toHaveBeenCalledWith(SID, 'en-US');
    expect(m.ctOne).not.toHaveBeenCalled();
  });
  it('PUT [id] never calls CIL', async () => {
    const res = await PUT(new Request('http://x', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'pause' }) }), ctx);
    expect(res.status).toBe(200);
    expect(m.ctApply).toHaveBeenCalledTimes(1);
    expect(m.cilList).not.toHaveBeenCalled();
    expect(m.cilOne).not.toHaveBeenCalled();
  });
});
