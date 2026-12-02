// X4-00 spike: CIL shopping lists as the demo customer Noah. Adds then removes its own test lines; prints shapes and error codes only.
// Usage (from b2c-foodservice/storefront): node ../../experiments/cil/e15-lists.mjs
import { readFileSync } from 'node:fs';
import { liveUrls, loadEnvLocal } from '../../b2c-foodservice/storefront/scripts/cil/record.mjs';

const env = loadEnvLocal();
const urls = liveUrls(env);
const market = { locale: 'en-US', currency: 'USD', country: 'US' };
const post = async (url, body, token, method = 'POST') => {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => ({})) };
};
const gql = async (token, query, variables = {}) => (await post(urls.graphql, { operationName: 'E15', query, variables }, token)).json;

const src = readFileSync(new URL('../../b2c-foodservice/storefront/lib/auth/demo-customers.ts', import.meta.url), 'utf8');
const email = /key: 'mcf-customer-noah', email: '([^']+)'/.exec(src)[1];
const anon = await post(`${urls.identity}/session`, { grant_type: 'anonymous', ...market });
const up = await post(`${urls.identity}/session`, { grant_type: 'password', email, password: env.DEMO_LOGIN_PASSWORD, ...market }, anon.json.token);
const token = up.json.token;
const show = (label, v) => console.log(`\n## ${label}\n${JSON.stringify(v, null, 1).slice(0, 1800)}`);

const LISTS = 'query E15 { shoppingLists { id name lineCount availableActions lines { id sku productName quantity addedAt } } }';
const before = await gql(token, LISTS);
show('1 shoppingLists before', before);
let list = before.data?.shoppingLists?.[0];
const created = [];
if (!list) {
  const c = await gql(token, 'mutation E15($i: CreateShoppingListInput!) { createShoppingList(input: $i) { shoppingList { id name lineCount } userErrors { code message field } } }', { i: { name: 'Saved items' } });
  show('5 createShoppingList when none exists', c);
  list = c.data?.createShoppingList?.shoppingList;
  created.push(list?.id);
} else {
  const c = await gql(token, 'mutation E15($i: CreateShoppingListInput!) { createShoppingList(input: $i) { shoppingList { id name lineCount } userErrors { code message field } } }', { i: { name: 'Saved items' } });
  show('5 createShoppingList when one exists', c);
  const id = c.data?.createShoppingList?.shoppingList?.id;
  if (id && id !== list.id) created.push(id);
}

const ADD = 'mutation E15($l: ID!, $s: String!) { addToShoppingList(listId: $l, sku: $s, quantity: 1) { shoppingList { id lineCount lines { id sku quantity addedAt } } userErrors { code message field } } }';
const SKU = 'MCFCOFCOLDBREW250WB';
const a1 = await gql(token, ADD, { l: list.id, s: SKU });
show('2a add SKU first time', a1);
const a2 = await gql(token, ADD, { l: list.id, s: SKU });
show('2b add the same SKU again (second line or quantity?)', a2);
show('3 add unknown SKU', await gql(token, ADD, { l: list.id, s: 'NO-SUCH-SKU-123' }));

const REMOVE = 'mutation E15($i: RemoveShoppingListLineInput!) { removeShoppingListLine(input: $i) { shoppingList { id lineCount } userErrors { code message field } } }';
show('4 remove a line id that is not on the list', await gql(token, REMOVE, { i: { listId: list.id, lineId: 'not-a-line' } }));

// Clean up: remove every line we added (lines with our SKU), delete lists we created.
const now = await gql(token, LISTS);
const mine = now.data?.shoppingLists?.find((l) => l.id === list.id)?.lines.filter((l) => l.sku === SKU) ?? [];
for (const l of mine) await gql(token, REMOVE, { i: { listId: list.id, lineId: l.id } });
for (const id of created) if (id) await gql(token, 'mutation E15($id: ID!) { deleteShoppingList(id: $id) { userErrors { code } } }', { id });
show('cleanup: lists after', (await gql(token, LISTS)).data?.shoppingLists?.map((l) => ({ id: l.id, lineCount: l.lineCount })));
