import 'server-only';
import { print, type DocumentNode } from 'graphql';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import { cilUrls } from '@/lib/cil/config';
import { CilError } from '@/lib/cil/errors';

export interface CilCallOptions {
  token: string;
  /** Default 2500 (DX-14). */
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 2500;
const printed = new WeakMap<DocumentNode, string>();

function queryOf(doc: DocumentNode): string {
  let q = printed.get(doc);
  if (q === undefined) {
    q = print(doc);
    printed.set(doc, q);
  }
  return q;
}

function operationNameOf(doc: DocumentNode): string {
  for (const d of doc.definitions) {
    if (d.kind === 'OperationDefinition' && d.name) return d.name.value;
  }
  throw new Error('cil_unnamed_operation');
}

interface GraphQlError { message?: string; extensions?: { code?: string } }

/** Runs one named operation and returns `data`. Throws CilError for transport errors and for a response with `errors`. userErrors are data. */
export async function cilQuery<TData, TVars extends Record<string, unknown>>(
  doc: TypedDocumentNode<TData, TVars>,
  variables: TVars,
  opts: CilCallOptions,
): Promise<TData> {
  const op = operationNameOf(doc);
  const started = Date.now();
  const log = (status: number | string) => console.info(JSON.stringify({ evt: 'cil_call', op, ms: Date.now() - started, status }));

  let res: Response;
  try {
    res = await fetch(cilUrls().graphql, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${opts.token}` },
      body: JSON.stringify({ operationName: op, query: queryOf(doc), variables }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch (e) {
    const name = (e as { name?: string })?.name;
    if (name === 'AbortError' || name === 'TimeoutError') {
      log('timeout');
      throw new CilError('timeout');
    }
    log('network');
    throw new CilError('network');
  }

  log(res.status);
  if (res.status === 401) throw new CilError('unauthenticated', 401);
  if (!res.ok) throw new CilError('http', res.status);

  let body: { data?: TData; errors?: GraphQlError[] };
  try {
    body = (await res.json()) as typeof body;
  } catch {
    throw new CilError('http', res.status);
  }

  if (Array.isArray(body.errors) && body.errors.length > 0) {
    const codes = body.errors.map((x) => x.extensions?.code).filter((c): c is string => typeof c === 'string');
    if (codes.includes('UNAUTHENTICATED')) throw new CilError('unauthenticated', res.status, codes);
    if (codes.includes('SESSION_MISSING_PRESENTMENT')) throw new CilError('missing_presentment', res.status, codes);
    throw new CilError('graphql', res.status, codes);
  }
  if (body.data === undefined || body.data === null) throw new CilError('graphql', res.status);
  return body.data;
}
