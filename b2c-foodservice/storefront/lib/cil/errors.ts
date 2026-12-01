// X0: proxy-safe. Imports only lib/errors.ts (no 'server-only', no next/headers, no @/lib/env).
import { AppError } from '@/lib/errors';

export type CilErrorKind = 'network' | 'timeout' | 'http' | 'graphql' | 'unauthenticated' | 'missing_presentment';

export class CilError extends Error {
  constructor(
    readonly kind: CilErrorKind,
    readonly status?: number,
    readonly codes: string[] = [],
  ) {
    super(`cil_${kind}`);
    this.name = 'CilError';
  }
}

export type FallbackReason =
  | 'no_session' | 'expired' | 'other_customer' | 'cil_error'
  | 'beyond_max_first' | 'unsupported_filter' | 'unsupported_product' | 'unsupported_input';

/** Thrown inside a CIL branch to ask withCilFallback for the lib/ct path (no write has happened). */
export class CilSkip extends Error {
  constructor(readonly reason: FallbackReason) {
    super(`cil_skip_${reason}`);
    this.name = 'CilSkip';
  }
}

/**
 * An AppError that also names the app's domain code (lib/api-domain.ts) when the route answers with one today.
 * D's `ErrorCode` stays closed, so the domain code travels beside it; the route turns it into `domainError(domainCode, status)`.
 */
export class CilUserError extends AppError {
  constructor(code: AppError['code'], status: number, readonly domainCode?: 'current_password_invalid' | 'price_unavailable') {
    super(code, status);
    this.name = 'CilUserError';
  }
}

/** The app error for one CIL userError code. */
export function userErrorToApp(code: string): AppError {
  switch (code) {
    case 'UNKNOWN_SKU':
    case 'LIST_NOT_FOUND':
    case 'ADDRESS_NOT_FOUND':
    case 'ORDER_NOT_FOUND':
      return new CilUserError('not_found', 404);
    case 'CUSTOMER_NOT_FOUND':
    case 'NOT_AUTHORIZED':
      return new CilUserError('unauthorized', 401);
    case 'FORBIDDEN_ACTION':
      return new CilUserError('forbidden', 403);
    case 'INVALID_INPUT':
    case 'INVALID_QUANTITY':
    case 'INVALID_COUNTRY':
      return new CilUserError('validation_failed', 422);
    // app/api/account/password/route.ts answers domainError('current_password_invalid', 400).
    case 'INVALID_CURRENT_PASSWORD':
      return new CilUserError('validation_failed', 400, 'current_password_invalid');
    // lib/ct/cart.ts rejects with domain code price_unavailable at 422.
    case 'PRICE_NOT_AVAILABLE':
      return new CilUserError('validation_failed', 422, 'price_unavailable');
    default:
      console.info(JSON.stringify({ evt: 'cil_unmapped_user_error', code }));
      return new CilUserError('internal_error', 500);
  }
}

/** The app error for a CilError: 'unauthenticated' is 401 unauthorized; everything else is 503 upstream_unavailable. */
export function cilErrorToApp(e: CilError): AppError {
  if (e.kind === 'unauthenticated') return new AppError('unauthorized', 401);
  return new AppError('upstream_unavailable', 503);
}
