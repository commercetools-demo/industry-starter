// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
// The extension's read-only commercetools client (D3). Never logs a token, a customer id or a body.

export interface Ctx {
  now(): number;
  config: Readonly<Record<string, string>>;
}

const TIMEOUT_MS = 1500;
const REFRESH_BEFORE_MS = 60_000;

let cached: { key: string; token: string; expiresAt: number } | undefined;

function need(ctx: Ctx, key: string): string {
  const v = ctx.config[key];
  if (!v) throw new Error('malva_config_missing');
  return v;
}

/** Client-credentials token with the configured scopes, cached in module scope until 60 s before expiry. An optimisation, never a requirement. */
export async function ctToken(ctx: Ctx): Promise<string> {
  const id = need(ctx, 'CT_CLIENT_ID');
  const secret = need(ctx, 'CT_CLIENT_SECRET');
  const authUrl = need(ctx, 'CT_AUTH_URL');
  const key = `${authUrl}|${id}`;
  if (cached && cached.key === key && cached.expiresAt - REFRESH_BEFORE_MS > ctx.now()) return cached.token;
  const scope = ctx.config.CT_SCOPES;
  const body = new URLSearchParams({ grant_type: 'client_credentials', ...(scope ? { scope } : {}) });
  let res: Response;
  try {
    res = await fetch(`${authUrl}/oauth/token`, {
      method: 'POST',
      headers: { authorization: `Basic ${btoa(`${id}:${secret}`)}`, 'content-type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new Error('malva_upstream');
  }
  if (!res.ok) throw new Error('malva_upstream');
  const json = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) throw new Error('malva_upstream');
  cached = { key, token: json.access_token, expiresAt: ctx.now() + (json.expires_in ?? 3600) * 1000 };
  return json.access_token;
}

/** Tests only. */
export function resetTokenCacheForTest(): void {
  cached = undefined;
}

/** GET {CT_API_URL}/{CT_PROJECT_KEY}{path} with the token and a 1500 ms timeout (DX-14). Throws Error('ct_<status>') on a non-2xx answer, never with the body. */
export async function ctGet<T>(ctx: Ctx, path: string): Promise<T> {
  const token = await ctToken(ctx);
  const url = `${need(ctx, 'CT_API_URL')}/${need(ctx, 'CT_PROJECT_KEY')}${path}`;
  const started = ctx.now();
  let res: Response;
  try {
    res = await fetch(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    console.log(JSON.stringify({ evt: 'malva_ct', path: path.split('?')[0], status: 'timeout_or_network', ms: ctx.now() - started }));
    throw new Error('malva_upstream');
  }
  console.log(JSON.stringify({ evt: 'malva_ct', path: path.split('?')[0], status: res.status, ms: ctx.now() - started }));
  if (!res.ok) throw new Error(`ct_${res.status}`);
  return (await res.json()) as T;
}

/** Builds `?a=b&c=d` with encodeURIComponent on every key and value; an array repeats the key; undefined is skipped. */
export function query(params: Record<string, string | number | string[] | undefined>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue;
    for (const item of Array.isArray(v) ? v : [v]) parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(item))}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

/** A commercetools id. Anything else never reaches a predicate. */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The app's SKU pattern (storefront lib/ct/inventory.ts SKU_PATTERN). */
export const SKU_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
