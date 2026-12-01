// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
// DX-19: a record leaves the extension as an allowlisted JSON string. Each pick keeps exactly the properties the app mapper reads
// (storefront lib/mappers/*) and nothing else, so a field added to the resource later never leaks.

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Copies the listed keys that are present. */
export function pick(o: unknown, keys: readonly string[]): Obj {
  const out: Obj = {};
  if (!isObj(o)) return out;
  for (const k of keys) if (o[k] !== undefined) out[k] = o[k];
  return out;
}

const sub = (o: unknown, key: string, keys: readonly string[]): Obj | undefined => {
  if (!isObj(o) || !isObj(o[key])) return undefined;
  return pick(o[key], keys);
};

/** mapChannel reads: id, key, roles (InventorySupply), name, address, geoLocation.coordinates and the custom fields below. */
export function pickChannel(c: unknown): Obj {
  const o = isObj(c) ? c : {};
  const address = sub(o, 'address', ['country', 'streetNumber', 'streetName', 'city', 'postalCode', 'phone']);
  const geo = isObj(o.geoLocation) && Array.isArray(o.geoLocation.coordinates) ? { coordinates: o.geoLocation.coordinates } : undefined;
  const fields = isObj(o.custom) ? sub(o.custom, 'fields', ['hours', 'addressLine', 'city', 'postalCode', 'collectionMinutes', 'phone']) : undefined;
  return {
    ...pick(o, ['id', 'key', 'roles', 'name']),
    ...(address ? { address } : {}),
    ...(geo ? { geoLocation: geo } : {}),
    ...(fields ? { custom: { fields } } : {}),
  };
}

/** mapRecurrencePolicy reads: id, key, name, schedule (type, intervalUnit, value). */
export function pickRecurrencePolicy(p: unknown): Obj {
  const o = isObj(p) ? p : {};
  const schedule = sub(o, 'schedule', ['type', 'intervalUnit', 'value']);
  return { ...pick(o, ['id', 'key', 'name']), ...(schedule ? { schedule } : {}) };
}

/** toReviewView reads: id, rating, title, text, authorName, createdAt, locale, custom.fields.verifiedPurchase. No customer, no uniquenessValue, no email. */
export function pickReview(r: unknown): Obj {
  const o = isObj(r) ? r : {};
  const verified = isObj(o.custom) && isObj(o.custom.fields) ? o.custom.fields.verifiedPurchase : undefined;
  return {
    ...pick(o, ['id', 'rating', 'title', 'text', 'authorName', 'createdAt', 'locale']),
    ...(verified === undefined ? {} : { custom: { fields: { verifiedPurchase: verified } } }),
  };
}

const LINE_ATTRIBUTES = new Set(['capsulesPerPack', 'sizeGrams', 'grind']);

function pickLine(l: unknown): Obj {
  const o = isObj(l) ? l : {};
  const variant = isObj(o.variant) ? o.variant : undefined;
  const attributes = Array.isArray(variant?.attributes)
    ? (variant.attributes as unknown[]).filter((a) => isObj(a) && LINE_ATTRIBUTES.has(String(a.name))).map((a) => pick(a, ['name', 'value']))
    : [];
  const firstImage = Array.isArray(variant?.images) ? sub({ i: (variant.images as unknown[])[0] }, 'i', ['url']) : undefined;
  const price = isObj(o.price)
    ? { ...pick(o.price, ['value']), ...(isObj(o.price.discounted) ? { discounted: pick(o.price.discounted, ['value']) } : {}) }
    : undefined;
  const info = isObj(o.recurrenceInfo) ? o.recurrenceInfo : undefined;
  const policy = info && isObj(info.recurrencePolicy)
    ? { ...pick(info.recurrencePolicy, ['id']), ...(isObj(info.recurrencePolicy.obj) ? { obj: pick(info.recurrencePolicy.obj, ['schedule']) } : {}) }
    : undefined;
  return {
    ...pick(o, ['id', 'productId', 'productSlug', 'name', 'quantity', 'totalPrice']),
    ...(variant ? { variant: { ...pick(variant, ['sku']), attributes, ...(firstImage ? { images: [firstImage] } : {}) } } : {}),
    ...(price ? { price } : {}),
    ...(info ? { recurrenceInfo: { ...pick(info, ['priceSelectionMode']), ...(policy ? { recurrencePolicy: policy } : {}) } } : {}),
  };
}

const lines = (x: unknown): Obj[] => (isObj(x) && Array.isArray(x.lineItems) ? (x.lineItems as unknown[]).map(pickLine) : []);

/**
 * mapRecurringOrder reads: id, version, recurringOrderState, schedule, nextOrderAt, lastOrderAt, startsAt, skipConfiguration, the
 * expanded cart's lines and totalPrice, and the origin order's id, orderNumber and lines. Not customer, customerEmail, addresses or audit fields.
 */
export function pickRecurringOrder(r: unknown): Obj {
  const o = isObj(r) ? r : {};
  const cart = isObj(o.cart) ? o.cart : undefined;
  const cartObj = cart && isObj(cart.obj) ? cart.obj : undefined;
  const origin = isObj(o.originOrder) ? o.originOrder : undefined;
  const originObj = origin && isObj(origin.obj) ? origin.obj : undefined;
  return {
    ...pick(o, ['id', 'version', 'recurringOrderState', 'schedule', 'nextOrderAt', 'lastOrderAt', 'startsAt', 'skipConfiguration']),
    ...(cart ? { cart: { ...pick(cart, ['id']), ...(cartObj ? { obj: { lineItems: lines(cartObj), ...pick(cartObj, ['totalPrice']) } } : {}) } } : {}),
    ...(origin ? { originOrder: { ...pick(origin, ['id']), ...(originObj ? { obj: { ...pick(originObj, ['orderNumber']), lineItems: lines(originObj) } } : {}) } } : {}),
  };
}
