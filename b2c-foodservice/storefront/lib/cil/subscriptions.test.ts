// @vitest-environment node
// X7-04 and X7-05: policies and subscriptions through CIL. cilQuery and the mappers' inputs are mocked.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CilSkip } from '@/lib/cil/errors';

const h = vi.hoisted(() => ({ me: null as unknown, policies: [] as { id: string; json: string }[] }));
vi.mock('@/lib/cil/__generated__/graphql', () => {
  const doc = (name: string) => ({ kind: 'Document', definitions: [{ kind: 'OperationDefinition', name: { value: name } }] });
  return { CilMySubscriptionsDocument: doc('CilMySubscriptions'), CilRecurrencePoliciesDocument: doc('CilRecurrencePolicies') };
});
vi.mock('@/lib/cil/graphql', () => ({
  cilQuery: async (d: { definitions: { name: { value: string } }[] }) =>
    d.definitions[0]!.name.value === 'CilMySubscriptions' ? { me: h.me } : { recurrencePolicies: h.policies },
}));
vi.mock('@/lib/cil/shopper', () => ({ getShopperToken: async () => 'tok' }));
vi.mock('@/lib/cil/catalog-session', () => ({ withCatalogToken: async (_s: string, _m: unknown, fn: (t: string) => unknown) => fn('tok') }));
vi.mock('@/lib/ct/public-cache', () => ({ cachedPublic: (_k: string, _p: string[], fn: unknown) => fn }));
vi.mock('@/lib/mappers/recurrence-policy', () => ({ mapRecurrencePolicy: (p: { key: string; id: string }) => ({ id: p.id, key: p.key, name: p.key, schedule: { unit: 'Weeks', value: 2 } }) }));
vi.mock('@/lib/mappers/recurring-order', () => ({ mapRecurringOrder: (r: { id: string }, locale: string) => ({ id: r.id, locale }) }));

import { getRecurrencePoliciesViaCil, getRecurrencePolicyByKeyViaCil, getSubscriptionViaCil, listSubscriptionsViaCil } from '@/lib/cil/subscriptions';

const rec = (id: string) => ({ id, json: JSON.stringify({ id }) });
beforeEach(() => {
  h.me = { subscriptions: [rec('s1'), rec('s2')] };
  h.policies = [{ id: 'p1', json: JSON.stringify({ id: 'p1', key: 'every-2-weeks' }) }, { id: 'p2', json: JSON.stringify({ id: 'p2', key: 'monthly' }) }];
});

describe('policies', () => {
  it('the CIL policies are mapped with the existing mapper', async () => {
    expect((await getRecurrencePoliciesViaCil('en-US')).map((p) => p.key)).toEqual(['every-2-weeks', 'monthly']);
  });
  it('getRecurrencePolicyByKey answers from the CIL list', async () => {
    expect((await getRecurrencePolicyByKeyViaCil('monthly', 'en-US'))?.id).toBe('p2');
  });
  it('an unknown key is null', async () => {
    expect(await getRecurrencePolicyByKeyViaCil('nope', 'en-US')).toBeNull();
  });
});

describe('subscriptions', () => {
  it('the list is mapped in the order CIL gives (newest first)', async () => {
    expect((await listSubscriptionsViaCil('en-US')).map((s) => s.id)).toEqual(['s1', 's2']);
  });
  it('a customer without subscriptions gets an empty list', async () => {
    h.me = { subscriptions: [] };
    expect(await listSubscriptionsViaCil('en-US')).toEqual([]);
  });
  it('a session without a customer is a skip', async () => {
    h.me = null;
    await expect(listSubscriptionsViaCil('en-US')).rejects.toBeInstanceOf(CilSkip);
  });
  it('GET [id] of a foreign id is 404 through CIL', async () => {
    await expect(getSubscriptionViaCil('someone-elses', 'en-US')).rejects.toMatchObject({ status: 404 });
  });
  it('GET [id] of an own id finds it', async () => {
    expect((await getSubscriptionViaCil('s2', 'en-US')).id).toBe('s2');
  });
});
