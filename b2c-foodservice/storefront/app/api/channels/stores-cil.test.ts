// @vitest-environment node
// X6-03: /api/channels and /api/availability with the `stores` domain on and off. Both paths are mocked; the bodies must match.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CLOSED_ALL_WEEK } from '@/lib/hours';
import { CilError } from '@/lib/cil/errors';
import type { SkuAvailability, Store } from '@/lib/types';

const m = vi.hoisted(() => ({ cilStores: vi.fn(), ctStores: vi.fn(), cilAvail: vi.fn(), ctAvail: vi.fn() }));
vi.mock('@/lib/session', () => ({ getSession: async () => ({}), getMarket: async () => ({ country: 'US', currency: 'USD', locale: 'en-US' }) }));
vi.mock('@/lib/cil/stores', () => ({ getStoresForCountryViaCil: m.cilStores, getStoreAvailabilityViaCil: m.cilAvail }));
vi.mock('@/lib/ct/channels', () => ({ getStoresForCountry: m.ctStores }));
vi.mock('@/lib/ct/inventory', () => ({ SKU_PATTERN: /^[A-Za-z0-9._-]{1,64}$/, getStoreAvailability: m.ctAvail }));

import { GET as AVAILABILITY } from '@/app/api/availability/route';
import { GET as CHANNELS } from './route';

const store = (key: string): Store => ({ id: key, key, name: key, addressLine: 'x', city: 'NYC', postalCode: '10001', country: 'US', hours: CLOSED_ALL_WEEK, timeZone: 'America/New_York', collectionMinutes: 15 });
const avail: SkuAvailability = { sku: 'POD', ship: 'in', stores: [{ storeKey: 'mcf-store-a', quantity: 3, state: 'low' }] };
const ctx = { params: Promise.resolve({}) };
const channels = () => CHANNELS(new Request('http://x/api/channels'), ctx);
const availability = () => AVAILABILITY(new Request('http://x/api/availability?sku=POD'), ctx);

beforeEach(() => {
  vi.stubEnv('CIL_DOMAINS', 'stores');
  for (const f of Object.values(m)) f.mockReset();
  m.cilStores.mockResolvedValue([store('mcf-store-a')]);
  m.ctStores.mockResolvedValue([store('mcf-store-a')]);
  m.cilAvail.mockResolvedValue(avail);
  m.ctAvail.mockResolvedValue(avail);
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

describe('stores domain', () => {
  it('GET /api/channels answers the same body through CIL', async () => {
    const viaCil = await (await channels()).json();
    vi.stubEnv('CIL_DOMAINS', '');
    expect(await (await channels()).json()).toEqual(viaCil);
    expect(m.cilStores).toHaveBeenCalledTimes(1);
  });
  it('GET /api/availability answers the same body through CIL', async () => {
    const viaCil = await (await availability()).json();
    vi.stubEnv('CIL_DOMAINS', '');
    expect(await (await availability()).json()).toEqual(viaCil);
    expect(m.cilAvail).toHaveBeenCalledTimes(1);
  });
  it('a CIL error on the store read falls back to lib/ct', async () => {
    m.cilStores.mockRejectedValue(new CilError('timeout'));
    const res = await channels();
    expect(res.status).toBe(200);
    expect(m.ctStores).toHaveBeenCalledTimes(1);
  });
  it('with stores off no CIL call is made', async () => {
    vi.stubEnv('CIL_DOMAINS', 'catalog');
    await channels();
    await availability();
    expect(m.cilStores).not.toHaveBeenCalled();
    expect(m.cilAvail).not.toHaveBeenCalled();
  });
});
