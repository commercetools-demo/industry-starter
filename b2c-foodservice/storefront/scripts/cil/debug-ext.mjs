// Prints the raw answer of one extension query (errors included, no tokens). Usage: node scripts/cil/debug-ext.mjs '<query>'
import { liveUrls, loadEnvLocal } from './record.mjs';

const urls = liveUrls(loadEnvLocal());
const mint = await fetch(`${urls.identity}/session`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ grant_type: 'anonymous', locale: 'en-US', currency: 'USD', country: 'US' }),
});
const { token } = await mint.json();
const res = await fetch(urls.graphql, {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
  body: JSON.stringify({ operationName: 'Debug', query: process.argv[2], variables: {} }),
});
console.log(res.status, JSON.stringify(await res.json().catch(() => ({})), null, 1).slice(0, 2500));
