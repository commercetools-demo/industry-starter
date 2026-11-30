'use client';

import useSWR, { type ScopedMutator } from 'swr';
import { jsonFetcher } from '@/hooks/fetcher';
import { KEY_CART } from '@/lib/cache-keys';
import type { Cart } from '@/lib/types';

/**
 * After a write whose answer is not the full cart: drop the cached cart, and read it again wherever it is shown. A bare
 * `mutate(KEY_CART)` only re-reads mounted readers; with none mounted (the bag page is not open) the old value stays in the cache, and
 * the next page that mounts `useCart` shows it instead of its fresh server `initialCart` (which is only a fallback, and
 * `revalidateOnMount` is off). Clearing the entry makes that page use its `initialCart`.
 */
export function invalidateCart(mutate: ScopedMutator): Promise<unknown> {
  return mutate(KEY_CART, undefined, { revalidate: true });
}

/**
 * The shopper's full cart (`null` without one): lines, groups, engine totals, codes, notices (workstream I). Revalidates on
 * focus. `enabled: false` reads nothing (the drawer waits until it is opened). On the cart page the server passes `initialCart` so there is no loading flash. Write with `useCartMutations`, which
 * sets this key from each response body (`mutate(KEY_CART, { cart }, { revalidate: false })`); never patch it by hand.
 */
export function useCart(options: { initialCart?: Cart | null; enabled?: boolean } = {}) {
  const { initialCart, enabled = true } = options;
  const { data, error, isLoading, isValidating, mutate } = useSWR<{ cart: Cart | null }>(
    enabled ? KEY_CART : null,
    () => jsonFetcher<{ cart: Cart | null }>('/api/cart'),
    {
      revalidateOnFocus: true,
      // The server just read the cart: no refetch on mount (a late answer could overwrite a faster write). Focus still revalidates.
      ...(initialCart !== undefined ? { fallbackData: { cart: initialCart }, revalidateOnMount: false } : {}),
    },
  );
  // With a seeded or cached cart there is nothing to wait for (a background refresh is `isValidating`).
  return { cart: data?.cart ?? null, isLoading: isLoading && data === undefined, isValidating, error: error as unknown, mutate };
}
