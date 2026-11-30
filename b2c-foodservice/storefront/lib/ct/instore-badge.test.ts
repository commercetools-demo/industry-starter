// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  cart: {} as Record<string, unknown>,
  posts: [] as unknown[][],
  info: { id: 'type-1', fields: new Set(['isCafePickup', 'badgeImageUrl']) } as null | { id: string; fields: Set<string> },
  typeActions: [] as unknown[],
  getStatus: 200,
}));

vi.mock('@/lib/ct/client', () => ({
  apiRoot: {
    carts: () => ({
      withId: () => ({
        get: () => ({
          execute: async () => {
            if (h.getStatus === 404) throw Object.assign(new Error('nf'), { statusCode: 404 });
            return { body: h.cart };
          },
        }),
        post: ({ body }: { body: { actions: unknown[] } }) => ({
          execute: async () => {
            h.posts.push(body.actions);
            return { body: h.cart };
          },
        }),
      }),
    }),
  },
}));
vi.mock('@/lib/ct/order-type', () => ({
  BADGE_IMAGE_FIELD: 'badgeImageUrl',
  orderTypeInfo: async () => h.info,
  orderTypeCartActions: async () => h.typeActions,
}));

import { setCartBadgeImage } from './instore-badge';

const URL_ = 'https://storage.googleapis.com/b/badge.jpg';
const SET = { action: 'setCustomField', name: 'badgeImageUrl', value: URL_ };

beforeEach(() => {
  h.cart = { id: 'cart-1', version: 1, cartState: 'Active', custom: { type: { typeId: 'type', id: 'type-1' }, fields: { isCafePickup: true } } };
  h.posts = [];
  h.info = { id: 'type-1', fields: new Set(['isCafePickup', 'badgeImageUrl']) };
  h.typeActions = [];
  h.getStatus = 200;
});

describe('setCartBadgeImage (D-063)', () => {
  it('writes the URL on a bag that has the In-store type', async () => {
    expect(await setCartBadgeImage('cart-1', URL_)).toBe('ok');
    expect(h.posts).toEqual([[SET]]);
  });
  it('a bag without the type gets it in the same update, then the field', async () => {
    h.cart = { ...h.cart, custom: undefined };
    const type = { action: 'setCustomType', type: { typeId: 'type', key: 'cafe-pickup-order-type' }, fields: { isCafePickup: true } };
    h.typeActions = [type];
    expect(await setCartBadgeImage('cart-1', URL_)).toBe('ok');
    expect(h.posts).toEqual([[type, SET]]);
  });
  it('a type without badgeImageUrl, a missing type, or a foreign custom type: no_field, nothing written', async () => {
    h.info = { id: 'type-1', fields: new Set(['isCafePickup']) };
    expect(await setCartBadgeImage('cart-1', URL_)).toBe('no_field');
    h.info = null;
    expect(await setCartBadgeImage('cart-1', URL_)).toBe('no_field');
    h.info = { id: 'type-1', fields: new Set(['isCafePickup', 'badgeImageUrl']) };
    h.cart = { ...h.cart, custom: { type: { typeId: 'type', id: 'someone-else' }, fields: {} } };
    expect(await setCartBadgeImage('cart-1', URL_)).toBe('no_field');
    expect(h.posts).toEqual([]);
  });
  it('an ordered or deleted bag: no_cart', async () => {
    h.cart = { ...h.cart, cartState: 'Ordered' };
    expect(await setCartBadgeImage('cart-1', URL_)).toBe('no_cart');
    h.getStatus = 404;
    expect(await setCartBadgeImage('cart-1', URL_)).toBe('no_cart');
    expect(h.posts).toEqual([]);
  });
});
