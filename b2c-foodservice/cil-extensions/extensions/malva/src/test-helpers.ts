// SPDX-License-Identifier: MIT
// Copyright (c) 2026 commercetools GmbH. Freely available, AS IS and UNSUPPORTED.
import { vi } from 'vitest';
import type { Ctx } from './ct';

export const PID = '11111111-1111-4111-8111-111111111111';
export const PID2 = '22222222-2222-4222-8222-222222222222';
export const CID = '33333333-3333-4333-8333-333333333333';

export function makeCtx(over: Partial<Ctx> = {}): Ctx & { time: number } {
  const state = { time: 1_000_000 };
  return {
    get time() { return state.time; },
    set time(v: number) { state.time = v; },
    now: () => state.time,
    config: {
      CT_PROJECT_KEY: 'proj', CT_AUTH_URL: 'https://auth.test', CT_API_URL: 'https://api.test',
      CT_CLIENT_ID: 'id', CT_CLIENT_SECRET: 'secret', CT_SCOPES: 'view_products:proj',
    },
    ...over,
  } as Ctx & { time: number };
}

type Handler = (url: URL, init?: RequestInit) => { status?: number; body: unknown } | Promise<{ status?: number; body: unknown }>;

/** Stubs global fetch. The token endpoint always answers; every other call goes to `api`. Returns the recorded API calls. */
export function stubFetch(api: Handler, expiresIn = 3600) {
  const calls: URL[] = [];
  let tokenCalls = 0;
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname === '/oauth/token') {
      tokenCalls += 1;
      return new Response(JSON.stringify({ access_token: 'tok', expires_in: expiresIn }), { status: 200 });
    }
    calls.push(url);
    const r = await api(url, init);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  });
  return { calls, tokens: () => tokenCalls };
}
