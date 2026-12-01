// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
import { pickRecurringOrder } from '../allowlists';
import { ctGet, query, UUID, type Ctx } from '../ct';

interface Parent { id?: string; _ctId?: string }

export const Customer = {
  /**
   * The signed-in customer's recurring orders. The customer is `parent._ctId` only: no argument names a customer (DX-06), and
   * the gateway resolves `Customer` for the session's own `me`. The read copies storefront lib/ct/recurring-orders.ts listRecurringOrders.
   */
  subscriptions: async (p: Parent, _a: unknown, ctx: Ctx) => {
    if (!p._ctId || !UUID.test(p._ctId)) return [];
    const res = await ctGet<{ results: { id: string }[] }>(
      ctx,
      `/recurring-orders${query({
        where: 'customer(id=:customerId)', 'var.customerId': p._ctId,
        expand: ['cart', 'originOrder'], sort: ['createdAt desc'], limit: 50,
      })}`,
    );
    return res.results.map((r) => ({ id: r.id, json: JSON.stringify(pickRecurringOrder(r)) }));
  },
};
