import 'server-only';
import type { Cart, CartUpdateAction, CustomFields, Order, OrderUpdateAction } from '@commercetools/platform-sdk';
import { isInstore } from '@/lib/app-mode';
import { apiRoot } from '@/lib/ct/client';
import { LEGACY_ORDER_TYPE_KEY, ORDER_TYPE_KEY } from '@/lib/ct/order-type-key';
import { updateWithRetry } from '@/lib/ct/retry';

/**
 * The order type of a cart or an order (workstream R; D-042, superseded in its key by D-063).
 *
 * Every cart made in the In-store companion carries `custom: { type: { key: 'cafe-pickup-order-type' }, fields: { isCafePickup: true } }`
 * (plus `orderType: 'in-store-purchase'` when the type defines that field). The type is the owner's (Merchant Center or the seed's
 * types step); until it exists the storefront must not break: it logs once, skips the fields, and the shopper notices nothing. The
 * check reads the type by key (scope `view_types`) and is cached, so creating the type needs no redeploy. Only fields the type
 * defines are written, so a type without `orderType` is fine.
 *
 * A cart that still carries the type before D-063 (`instore-order-type`) is ours too: it is moved to the new type in one
 * `setCustomType`. Any other custom type is foreign and never overwritten.
 */
export { ORDER_TYPE_KEY };
export const ORDER_TYPE_FIELD = 'orderType';
export const IN_STORE_PURCHASE = 'in-store-purchase';
export const CAFE_PICKUP_FIELD = 'isCafePickup';
export const BADGE_IMAGE_FIELD = 'badgeImageUrl';

export interface OrderTypeCustom {
  type: { typeId: 'type'; key: string };
  fields: Record<string, string | boolean>;
}

/** What the storefront knows about the project's type: its id and the names of its fields. */
export interface TypeInfo { id: string; fields: ReadonlySet<string> }

const PRESENT_MS = 5 * 60 * 1000;
const MISSING_MS = 60 * 1000;
const FAILED_MS = 15 * 1000;

type Lookup = { info: TypeInfo | null; until: number };
const cache = new Map<string, Lookup>();
let loggedMissing = false;

/** Test seam: forget the cached lookups and the "logged once" flag. */
export function resetOrderTypeCache(): void {
  cache.clear();
  loggedMissing = false;
}

/** The type by key, or null when the project does not have it (or it could not be read). Never throws. */
async function lookup(key: string): Promise<TypeInfo | null> {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.until > now) return hit.info;
  let entry: Lookup;
  try {
    const { body } = await apiRoot.types().withKey({ key }).get().execute();
    entry = { info: { id: body.id, fields: new Set((body.fieldDefinitions ?? []).map((f) => f.name)) }, until: now + PRESENT_MS };
    if (key === ORDER_TYPE_KEY) loggedMissing = false;
  } catch (e) {
    const status = (e as { statusCode?: number })?.statusCode;
    if (status === 404) {
      if (key === ORDER_TYPE_KEY && !loggedMissing) {
        loggedMissing = true;
        console.warn(JSON.stringify({ event: 'instore_order_type_missing', key }));
      }
      entry = { info: null, until: now + MISSING_MS };
    } else {
      // A network or permission problem is not "missing": ask again soon, and say so once per window.
      console.warn(JSON.stringify({ event: 'instore_order_type_check_failed', key, status }));
      entry = { info: null, until: now + FAILED_MS };
    }
  }
  cache.set(key, entry);
  return entry.info;
}

/** The project's In-store type, or null (website mode never asks). */
export async function orderTypeInfo(): Promise<TypeInfo | null> {
  return isInstore() ? lookup(ORDER_TYPE_KEY) : null;
}

/** Pure. The fields an In-store cart or order carries, limited to the fields the type defines. */
export function desiredFields(info: Pick<TypeInfo, 'fields'>): Record<string, string | boolean> {
  return {
    ...(info.fields.has(CAFE_PICKUP_FIELD) ? { [CAFE_PICKUP_FIELD]: true } : {}),
    ...(info.fields.has(ORDER_TYPE_FIELD) ? { [ORDER_TYPE_FIELD]: IN_STORE_PURCHASE } : {}),
  };
}

/** True when this deploy is the In-store companion and the project has the type. */
export async function orderTypeActive(): Promise<boolean> {
  return (await orderTypeInfo()) !== null;
}

/** The `custom` of a new cart, or undefined (website mode, or the type does not exist yet). */
export async function orderTypeCustom(): Promise<OrderTypeCustom | undefined> {
  const info = await orderTypeInfo();
  return info ? { type: { typeId: 'type', key: ORDER_TYPE_KEY }, fields: desiredFields(info) } : undefined;
}

/** A cart draft with the order type fields when they apply. The draft is not changed. */
export async function withOrderType<T extends object>(draft: T): Promise<T & { custom?: OrderTypeCustom }> {
  const custom = await orderTypeCustom();
  return custom ? { ...draft, custom } : draft;
}

type SetAction =
  | { action: 'setCustomType'; type: OrderTypeCustom['type']; fields: OrderTypeCustom['fields'] }
  | { action: 'setCustomField'; name: string; value: string | boolean };

/**
 * Pure. The update actions that make a resource an In-store order:
 *  - no custom type yet, or the type before D-063 (`legacyId`): `setCustomType` with the fields;
 *  - our type with a field missing or different: one `setCustomField` per field;
 *  - already right: nothing;
 *  - another custom type (the platform allows one per resource): nothing. Foreign data is never overwritten.
 */
export function planOrderTypeActions(custom: CustomFields | undefined, info: TypeInfo, legacyId: string | null = null): SetAction[] {
  const fields = desiredFields(info);
  if (!custom || (legacyId !== null && custom.type.id === legacyId)) {
    return [{ action: 'setCustomType', type: { typeId: 'type', key: ORDER_TYPE_KEY }, fields }];
  }
  if (custom.type.id !== info.id) return [];
  return Object.entries(fields)
    .filter(([name, value]) => custom.fields?.[name] !== value)
    .map(([name, value]) => ({ action: 'setCustomField', name, value }));
}

/** The id of the type before D-063, read only when a resource carries a custom type that is not the current one. */
async function legacyIdFor(custom: CustomFields | undefined, info: TypeInfo): Promise<string | null> {
  if (!custom || custom.type.id === info.id) return null;
  return (await lookup(LEGACY_ORDER_TYPE_KEY))?.id ?? null;
}

/** Actions for an existing cart (empty in website mode, when the type is missing, or when the cart is already right). */
export async function orderTypeCartActions(cart: Pick<Cart, 'custom'>): Promise<CartUpdateAction[]> {
  const info = await orderTypeInfo();
  if (!info) return [];
  const actions = planOrderTypeActions(cart.custom, info, await legacyIdFor(cart.custom, info));
  if (actions.length === 0 && cart.custom && cart.custom.type.id !== info.id) {
    console.warn(JSON.stringify({ event: 'instore_order_type_foreign_custom_type' }));
  }
  return actions as CartUpdateAction[];
}

/**
 * Post-order hook (D-042). The documentation says cart-level custom fields are copied to the order; this hook is the safety net for
 * an In-store order that still lacks them (one update, one retry on a conflict). Orders of other modes and orders that already carry
 * the fields are not touched. A failure is logged by the caller and never fails the order.
 */
export async function ensureOrderType(order: { id: string; orderType?: string | null }): Promise<void> {
  if (!isInstore() || order.orderType === IN_STORE_PURCHASE) return;
  const info = await orderTypeInfo();
  if (!info) return;
  await updateWithRetry(
    async () => (await apiRoot.orders().withId({ ID: order.id }).get().execute()).body as Order,
    async (current) => {
      const actions = planOrderTypeActions(current.custom, info, await legacyIdFor(current.custom, info)) as OrderUpdateAction[];
      if (actions.length === 0) return current;
      return (await apiRoot.orders().withId({ ID: current.id }).post({ body: { version: current.version, actions } }).execute()).body;
    },
  );
}
