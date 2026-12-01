// X2-02: what do price, priceBeforeDiscount and discountedPrice hold for a discounted product? Prices only.
import { GQL, rest } from './lib.mjs';
const US = { locale: 'en-US', currency: 'USD', country: 'US' };
const a = await rest('POST', '/session', { grant_type: 'anonymous', ...US });
const s = await rest('PUT', '/session/scope', { storeKey: 'mcf-brand-malva-coffee' }, a.json.token);
const q = `{ product(slug: "pod-one"){ slug price{ amount currencyCode } priceBeforeDiscount{ amount } discountedPrice{ value{ amount } productDiscount{ name key } } variants{ sku price{ amount } priceBeforeDiscount{ amount } discountedPrice{ value{ amount } } images{ url alt width height } } } }`;
const res = await (await fetch(GQL, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${s.json.token}` }, body: JSON.stringify({ query: q }) })).json();
console.log(JSON.stringify(res.errors ?? res.data, null, 1).slice(0, 1800));
