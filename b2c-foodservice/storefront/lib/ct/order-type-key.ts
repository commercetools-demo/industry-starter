import 'server-only';
import type { Cart } from '@commercetools/platform-sdk';
import { isInstore } from '@/lib/app-mode';

/** Key of the custom type that marks a cart (and the order made from it) as an In-store café pickup order (D-063). */
export const ORDER_TYPE_KEY = 'cafe-pickup-order-type';
/** The In-store type before D-063 (D-042). Still ours: a cart that carries it is moved to `ORDER_TYPE_KEY`. */
export const LEGACY_ORDER_TYPE_KEY = 'instore-order-type';

const INSTORE_KEYS: readonly string[] = [ORDER_TYPE_KEY, LEGACY_ORDER_TYPE_KEY];

/**
 * True when the website must not treat this cart as the shopper's: it carries an In-store custom type and this deploy is not the
 * In-store companion (which makes those carts itself). Needs the cart read with `expand=custom.type`; a cart read without the
 * expansion has no key to compare and is never hidden.
 */
export function isHiddenInstoreCart(cart: Pick<Cart, 'custom'>): boolean {
  const key = cart.custom?.type?.obj?.key;
  return !isInstore() && key !== undefined && INSTORE_KEYS.includes(key);
}
