import 'server-only';
import type { CartUpdateAction } from '@commercetools/platform-sdk';
import { apiRoot } from '@/lib/ct/client';
import { BADGE_IMAGE_FIELD, orderTypeCartActions, orderTypeInfo } from '@/lib/ct/order-type';
import { updateWithRetry } from '@/lib/ct/retry';

export type SetBadgeResult = 'ok' | 'no_cart' | 'no_field';

/**
 * Writes the uploaded badge photo's URL into the session bag's `badgeImageUrl` (D-063). The bag first gets the In-store type when it
 * lacks it (same update), so the field exists. `no_field` when the project's type is missing or has no `badgeImageUrl` field;
 * `no_cart` when the bag is gone or no longer active. The URL comes from the upload service only, never from a request body.
 */
export async function setCartBadgeImage(cartId: string, url: string): Promise<SetBadgeResult> {
  const info = await orderTypeInfo();
  if (!info || !info.fields.has(BADGE_IMAGE_FIELD)) return 'no_field';
  let result: SetBadgeResult = 'ok';
  await updateWithRetry(
    async () => (await apiRoot.carts().withId({ ID: cartId }).get().execute()).body,
    async (current) => {
      if (current.cartState !== 'Active') {
        result = 'no_cart';
        return current;
      }
      const typeActions = await orderTypeCartActions(current);
      const ours = current.custom?.type.id === info.id || typeActions.some((a) => a.action === 'setCustomType');
      if (!ours) {
        // A foreign custom type: the field cannot be written without overwriting someone else's data.
        result = 'no_field';
        return current;
      }
      const actions: CartUpdateAction[] = [...typeActions, { action: 'setCustomField', name: BADGE_IMAGE_FIELD, value: url }];
      return (await apiRoot.carts().withId({ ID: cartId }).post({ body: { version: current.version, actions } }).execute()).body;
    },
  ).catch((e: unknown) => {
    if ((e as { statusCode?: number })?.statusCode === 404) {
      result = 'no_cart';
      return null;
    }
    throw e;
  });
  return result;
}
