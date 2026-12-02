import 'server-only';
import { CilMySubscriptionsDocument, CilRecurrencePoliciesDocument } from '@/lib/cil/__generated__/graphql';
import { withCatalogToken } from '@/lib/cil/catalog-session';
import { CilError, CilSkip } from '@/lib/cil/errors';
import { cilQuery } from '@/lib/cil/graphql';
import { getShopperToken } from '@/lib/cil/shopper';
import type { listRecurringOrders } from '@/lib/ct/recurring-orders';
import { cachedPublic } from '@/lib/ct/public-cache';
import { mapRecurrencePolicy } from '@/lib/mappers/recurrence-policy';
import { mapRecurringOrder } from '@/lib/mappers/recurring-order';
import { AppError } from '@/lib/errors';
import type { RecurrencePolicyView, Subscription } from '@/lib/types';

type Policy = Parameters<typeof mapRecurrencePolicy>[0];
type Order = Awaited<ReturnType<typeof listRecurringOrders>>[number];
const MARKET = { locale: 'en-US', currency: 'USD', country: 'US' };

function parse<T>(json: string): T {
  try {
    return JSON.parse(json) as T;
  } catch {
    throw new CilError('graphql');
  }
}

async function fetchPolicies(locale: string): Promise<RecurrencePolicyView[]> {
  const data = await withCatalogToken('all', MARKET, (token) => cilQuery(CilRecurrencePoliciesDocument, {}, { token }));
  return data.recurrencePolicies.map((r) => mapRecurrencePolicy(parse<Policy>(r.json), locale)).filter((p): p is RecurrencePolicyView => p !== null);
}

/** X7-04: same kind and TTL as getRecurrencePolicies; the `cil-` key prefix keeps the two caches apart. */
export const getRecurrencePoliciesViaCil: (locale: string) => Promise<RecurrencePolicyView[]> = cachedPublic('recurrencePolicies', ['cil-recurrence-policies'], fetchPolicies);

export async function getRecurrencePolicyByKeyViaCil(key: string, locale: string): Promise<RecurrencePolicyView | null> {
  return (await getRecurrencePoliciesViaCil(locale)).find((p) => p.key === key) ?? null;
}

/** X7-05: the signed-in customer's subscriptions, newest first, never cached. A session without a customer is a skip. */
export async function listSubscriptionsViaCil(locale: string): Promise<Subscription[]> {
  const token = await getShopperToken();
  const data = await cilQuery(CilMySubscriptionsDocument, {}, { token });
  if (!data.me) throw new CilSkip('no_session');
  return data.me.subscriptions.map((r) => mapRecurringOrder(parse<Order>(r.json), locale));
}

/** One subscription of the shopper's own list. An unknown and a foreign id are the same 404 (the list holds only the shopper's own). */
export async function getSubscriptionViaCil(id: string, locale: string): Promise<Subscription> {
  const found = (await listSubscriptionsViaCil(locale)).find((s) => s.id === id);
  if (!found) throw new AppError('not_found', 404);
  return found;
}
