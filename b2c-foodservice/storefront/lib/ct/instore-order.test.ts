// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const URL_ = 'https://storage.googleapis.com/b/badge.jpg';
const OURS = { type: { typeId: 'type', id: 'type-1' }, fields: { isCafePickup: true } };

const h = vi.hoisted(() => ({
  cart: {} as Record<string, unknown>,
  cartPosts: [] as unknown[][],
  orderDraft: null as unknown,
  order: {} as Record<string, unknown>,
  orderPosts: [] as unknown[][],
  existing: null as null | { id: string },
}));

vi.mock('@/lib/ct/client', () => ({
  apiRoot: {
    carts: () => ({
      withId: () => ({
        get: () => ({ execute: async () => ({ body: h.cart }) }),
        post: ({ body }: { body: { actions: unknown[] } }) => ({
          execute: async () => {
            h.cartPosts.push(body.actions);
            return { body: { ...h.cart, version: 2 } };
          },
        }),
      }),
    }),
    orders: () => ({
      post: ({ body }: { body: unknown }) => ({
        execute: async () => {
          h.orderDraft = body;
          return { body: h.order };
        },
      }),
      withId: () => ({
        post: ({ body }: { body: { actions: unknown[] } }) => ({
          execute: async () => {
            h.orderPosts.push(body.actions);
            return { body: h.order };
          },
        }),
      }),
    }),
  },
}));
vi.mock('@/lib/ct/orders', () => ({ getOrderByNumber: async () => h.existing }));
vi.mock('@/lib/checkout/finalize', () => ({ finalizeOrder: async ({ orderId }: { orderId: string }) => ({ id: orderId }) }));
vi.mock('@/lib/ct/order-type', () => ({
  BADGE_IMAGE_FIELD: 'badgeImageUrl',
  orderTypeCartActions: async () => [],
  orderTypeInfo: async () => ({ id: 'type-1', fields: new Set(['isCafePickup', 'badgeImageUrl']) }),
}));

import { InstoreOrderRejected, placeInstoreOrder } from './instore-order';

const session = { cartId: 'cart-1' } as never;
const badgeForm = { who: { mode: 'badge' as const }, notify: { mode: 'email' as const, email: 'sam@x.co' } };
const nameForm = { who: { mode: 'name' as const, name: 'Sam Rivera' }, notify: { mode: 'email' as const, email: 'sam@company.com' } };
const cartWith = (fields: Record<string, unknown>) => ({
  id: 'cart-1', version: 1, cartState: 'Active', country: 'US', lineItems: [{ id: 'l1' }], custom: { ...OURS, fields: { ...OURS.fields, ...fields } },
});

beforeEach(() => {
  h.cart = cartWith({});
  h.cartPosts = [];
  h.orderDraft = null;
  h.order = { id: 'ord-1', version: 1, custom: { ...OURS, fields: { isCafePickup: true } } };
  h.orderPosts = [];
  h.existing = null;
});

describe('placeInstoreOrder: the badge photo (D-063)', () => {
  it('a badge order without an uploaded photo is refused before anything is written', async () => {
    await expect(placeInstoreOrder(session, 'US', badgeForm)).rejects.toBeInstanceOf(InstoreOrderRejected);
    expect(h.cartPosts).toEqual([]);
    expect(h.orderDraft).toBeNull();
  });

  it('a badge order with the photo on the bag is placed; an order that inherited the URL is not written again', async () => {
    h.cart = cartWith({ badgeImageUrl: URL_ });
    h.order = { id: 'ord-1', version: 1, custom: { ...OURS, fields: { isCafePickup: true, badgeImageUrl: URL_ } } };
    expect(await placeInstoreOrder(session, 'US', badgeForm)).toEqual({ id: 'ord-1' });
    expect(h.orderPosts).toEqual([]);
  });

  it('an order that did not inherit the URL gets it set on the order', async () => {
    h.cart = cartWith({ badgeImageUrl: URL_ });
    await placeInstoreOrder(session, 'US', badgeForm);
    expect(h.orderPosts).toEqual([[{ action: 'setCustomField', name: 'badgeImageUrl', value: URL_ }]]);
  });

  it('a name order clears a photo taken earlier, so the order carries none', async () => {
    h.cart = cartWith({ badgeImageUrl: URL_ });
    await placeInstoreOrder(session, 'US', nameForm);
    expect(h.cartPosts[0]).toContainEqual({ action: 'setCustomField', name: 'badgeImageUrl' });
    expect(h.orderPosts).toEqual([]);
  });

  it('a name order on a bag without a photo writes no badge action', async () => {
    await placeInstoreOrder(session, 'US', nameForm);
    expect(JSON.stringify(h.cartPosts)).not.toContain('badgeImageUrl');
  });
});
