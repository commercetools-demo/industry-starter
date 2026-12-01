import 'server-only';
import { cilEnabled, type CilDomain } from '@/lib/cil/config';
import { CilError, CilSkip, cilErrorToApp, type FallbackReason } from '@/lib/cil/errors';

const logFallback = (domain: CilDomain, reason: FallbackReason, kind?: string) =>
  console.info(JSON.stringify({ evt: 'cil_fallback', domain, reason, ...(kind ? { kind } : {}) }));

/**
 * Runs `cil` when the domain is on, otherwise `legacy`.
 * - CilSkip from `cil`: runs `legacy` and logs cil_fallback with the skip reason.
 * - CilError from `cil` on a read: runs `legacy` once and logs cil_fallback reason 'cil_error'.
 * - CilError from `cil` on a write (opts.write): throws cilErrorToApp(e). Never runs legacy (DX-13).
 * - Any other error: rethrown unchanged.
 */
export async function withCilFallback<T>(
  domain: CilDomain,
  cil: () => Promise<T>,
  legacy: () => Promise<T>,
  opts: { write?: boolean } = {},
): Promise<T> {
  if (!cilEnabled(domain)) return legacy();
  try {
    return await cil();
  } catch (e) {
    if (e instanceof CilSkip) {
      logFallback(domain, e.reason);
      return legacy();
    }
    if (e instanceof CilError) {
      if (opts.write) throw cilErrorToApp(e);
      logFallback(domain, 'cil_error', e.kind);
      return legacy();
    }
    throw e;
  }
}
