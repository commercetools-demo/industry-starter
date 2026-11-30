import { render, screen, waitFor } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SWRConfig, useSWRConfig } from 'swr';
import { invalidateCart, useCart } from '@/hooks/useCart';
import { KEY_CART } from '@/lib/cache-keys';
import type { Cart } from '@/lib/types';

const fresh = { id: 'cart-2', count: 1, lines: [] } as unknown as Cart;

function Bag({ initialCart }: { initialCart: Cart | null }) {
  const { cart } = useCart({ initialCart });
  return <p data-testid="bag">{cart ? `${cart.id}:${cart.count}` : 'empty'}</p>;
}

describe('invalidateCart: the bag page after a write made while it was not open', () => {
  it('a stale cached cart (the order just placed left `{ cart: null }`) gives way to the page\'s fresh server cart', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify({ cart: fresh }))));
    const cache = new Map();
    cache.set(KEY_CART, { data: { cart: null } });
    const grabbed: { mutate?: ReturnType<typeof useSWRConfig>['mutate'] } = {};
    function Grab() {
      const { mutate } = useSWRConfig();
      useEffect(() => {
        grabbed.mutate = mutate;
      }, [mutate]);
      return null;
    }
    const wrap = (children: ReactNode) => <SWRConfig value={{ provider: () => cache, dedupingInterval: 0 }}>{children}</SWRConfig>;
    const { rerender } = render(wrap(<Grab />));
    // Adding from the home page: no bag reader is mounted.
    await invalidateCart(grabbed.mutate!);
    rerender(wrap(<Bag initialCart={fresh} />));
    await waitFor(() => expect(screen.getByTestId('bag').textContent).toBe('cart-2:1'));
    vi.unstubAllGlobals();
  });
});
