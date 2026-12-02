import 'server-only';
import { CilChangePasswordDocument, CilUpdateNameDocument } from '@/lib/cil/__generated__/graphql';
import { userErrorToApp } from '@/lib/cil/errors';
import { cilQuery } from '@/lib/cil/graphql';
import { getShopperToken } from '@/lib/cil/shopper';

export interface NameChange { firstName?: string; lastName?: string }

/** X5-02: change the first and/or last name. Never logs the names. Throws CilSkip without a CIL session; the caller has already validated. */
export async function updateNameViaCil(change: NameChange): Promise<void> {
  const token = await getShopperToken();
  const input = { ...(change.firstName !== undefined ? { firstName: change.firstName } : {}), ...(change.lastName !== undefined ? { lastName: change.lastName } : {}) };
  const { updateProfile } = await cilQuery(CilUpdateNameDocument, { input }, { token });
  const err = updateProfile.userErrors[0];
  if (err) throw userErrorToApp(err.code);
}

/** X5-03: change the password. A wrong current password is `CilUserError` with domain code `current_password_invalid`. The passwords stay in these variables. */
export async function changePasswordViaCil(currentPassword: string, newPassword: string): Promise<void> {
  const token = await getShopperToken();
  const { changePassword } = await cilQuery(CilChangePasswordDocument, { currentPassword, newPassword }, { token });
  const err = changePassword.userErrors[0];
  if (err) throw userErrorToApp(err.code);
}
