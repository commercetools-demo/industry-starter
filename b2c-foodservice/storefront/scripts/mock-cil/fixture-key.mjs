// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
// The fixture key shared by the mock CIL server and the recorder (X0-08), so they agree on file names.
import { createHash } from 'node:crypto';

/** JSON with object keys sorted at every level, so key order never changes the hash. */
export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * `<operationName>/<first 10 hex chars of sha1(stableStringify({ variables, scope, identity }))>`.
 * `market` (a locale such as en-CA) is optional; it joins the hash only when given, so a market-independent fixture keeps the plain key.
 * The mock tries the market key first, then the plain key, then default.json.
 */
export function fixtureKey({ operationName, variables, scope, identity, market }) {
  const hash = createHash('sha1')
    .update(stableStringify({ variables: variables ?? {}, scope, identity, ...(market ? { market } : {}) }))
    .digest('hex')
    .slice(0, 10);
  return `${operationName}/${hash}`;
}
