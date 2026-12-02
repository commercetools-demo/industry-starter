import { NextResponse } from 'next/server';
import { handle, requireCustomer } from '@/lib/api';
import { domainError } from '@/lib/api-domain';
import { validatePassword } from '@/lib/auth/password-policy';
import { changePassword, isInvalidCurrentPassword } from '@/lib/ct/customer';
import { changePasswordViaCil } from '@/lib/cil/account';
import { CilUserError } from '@/lib/cil/errors';
import { withCilFallback } from '@/lib/cil/fallback';
import { renewShopperSession } from '@/lib/cil/shopper';
import { SAFE_MESSAGES } from '@/lib/errors';
import { hashKey, rateLimit } from '@/lib/rate-limit';
import { getMarket, getSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

const TEN_MINUTES = 10 * 60 * 1000;

/**
 * POST /api/account/password { currentPassword, newPassword } -> 200 { ok: true }.
 * 429 rate_limited (5 tries per 10 minutes per customer, `retryAfterSeconds`); 422 password_policy `{ failed }` (J's policy,
 * checked BEFORE any commercetools call); 400 current_password_invalid. Passwords are never logged or echoed.
 */
export const POST = handle('/api/account/password', async (req) => {
  const { customerId } = await requireCustomer();
  const limited = rateLimit(hashKey('password-change', customerId), { limit: 5, windowMs: TEN_MINUTES });
  if (!limited.allowed) {
    return Response.json(
      { error: { code: 'rate_limited', message: SAFE_MESSAGES.rate_limited, retryAfterSeconds: limited.retryAfterSeconds } },
      { status: 429, headers: { 'Retry-After': String(limited.retryAfterSeconds) } },
    );
  }
  const raw = (await req.json().catch(() => null)) as { currentPassword?: unknown; newPassword?: unknown } | null;
  const { currentPassword, newPassword } = raw ?? {};
  if (typeof currentPassword !== 'string' || !currentPassword || typeof newPassword !== 'string') {
    return domainError('invalid_request', 400);
  }
  const session = await getSession();
  const check = validatePassword(newPassword, session.customerEmail);
  if (!check.ok) return domainError('password_policy', 422, { failed: check.failed });
  try {
    await withCilFallback('account', () => changePasswordViaCil(currentPassword, newPassword), () => changePassword(customerId, currentPassword, newPassword), { write: true });
  } catch (e) {
    if (isInvalidCurrentPassword(e) || (e instanceof CilUserError && e.domainCode === 'current_password_invalid')) return domainError('current_password_invalid', 400);
    throw e;
  }
  // The platform ends the customer's CIL tokens on a password change (Q-X-12): sign in to CIL again with the new password.
  const res = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  return renewShopperSession(res, { email: session.customerEmail ?? '', password: newPassword, customerId, market: await getMarket() });
});
