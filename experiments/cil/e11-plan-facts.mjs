// Read-only facts the migration plan depends on: session response fields (names only), cursor format, money format,
// whether Customer.id is the commercetools id, and whether `reorder` copied line custom fields into the cart.
// Nothing is written. Tokens and passwords are never printed.
import { readFileSync } from 'node:fs';
import { anonymous, gql, rest } from './lib.mjs';
const env = Object.fromEntries(readFileSync(new URL('../../../../../b2c-foodservice/storefront/.env.local', import.meta.url), 'utf8')
  .split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.split('=')[0], l.slice(l.indexOf('=') + 1).replace(/^["']|["']$/g, '')]));
const out = (label, v) => console.log(`\n## ${label}\n` + JSON.stringify(v, null, 2).slice(0, 2500));

const anon = await anonymous();
out('1. anonymous session response: field names and expires_in', { keys: Object.keys(anon), expires_in: anon.expires_in, identity: anon.identity });

const page1 = await gql(anon.token, '{ search(first: 3) { totalCount pageInfo { hasNextPage endCursor } nodes { sku: defaultVariant { sku } price { amount currencyCode formatted } } } }');
const s = page1.json.data.search;
let decoded = null;
try { decoded = Buffer.from(s.pageInfo.endCursor, 'base64').toString('utf8'); } catch { decoded = 'not base64'; }
out('2. search page 1: cursor and its base64 decoding, money format', { endCursor: s.pageInfo.endCursor, decoded, nodes: s.nodes });

const page2 = await gql(anon.token, 'query($a:String){ search(first: 3, after: $a) { pageInfo { endCursor } nodes { defaultVariant { sku } } } }', { a: s.pageInfo.endCursor });
out('3. search page 2 (same cursor scheme?)', page2.json.data?.search ?? page2.json.errors);

const si = await rest('POST', '/session', { grant_type: 'password', email: 'noah.patel@example.com', password: env.DEMO_LOGIN_PASSWORD, locale: 'en-US', currency: 'USD', country: 'US' }, anon.token);
out('4. password session response: field names and expires_in', { status: si.status, keys: Object.keys(si.json ?? {}), expires_in: si.json?.expires_in, identity: si.json?.identity });
const t = si.json.token;

const me = await gql(t, '{ me { id email } cart { id lineCount lines { sku quantity priceMode custom { __typename ... on McfLineFulfilmentCustom { fulfilment brand parentId } } } } }');
const m = me.json.data;
out('5. me.id shape (UUID means commercetools id) and cart lines custom (lines added by reorder have none?)', {
  meIdLooksLikeUuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(m.me.id),
  meIdDecoded: (() => { try { return Buffer.from(m.me.id, 'base64').toString('utf8').replace(/[0-9a-f-]{36}/, '<uuid>'); } catch { return 'n/a'; } })(),
  cartIdDecoded: (() => { try { return Buffer.from(m.cart.id, 'base64').toString('utf8').replace(/[0-9a-f-]{36}/, '<uuid>'); } catch { return 'n/a'; } })(),
  lines: m.cart?.lines,
});
