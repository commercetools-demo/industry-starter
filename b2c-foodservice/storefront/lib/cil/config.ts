import 'server-only';
import { AppError } from '@/lib/errors';
import { getEnv } from '@/lib/env';
import { CIL_DOMAIN_NAMES, cilUrlsFromEnv, parseCilDomains, type CilDomain } from '@/lib/cil/urls';

export { CIL_DOMAIN_NAMES };
export type { CilDomain };

/** True when CIL_DOMAINS lists the domain. Reads process.env on every call (tests stub it). An unknown entry throws. */
export function cilEnabled(domain: CilDomain): boolean {
  return parseCilDomains(process.env.CIL_DOMAINS).includes(domain);
}

/** cilUrlsFromEnv() after the project check. Throws AppError('wrong_project', 500) on a mismatch or a missing key. */
export function cilUrls(): { identity: string; graphql: string } {
  const ctp = getEnv().CTP_PROJECT_KEY;
  if (process.env.CIL_PROJECT_KEY?.trim() !== ctp) throw new AppError('wrong_project', 500);
  return cilUrlsFromEnv();
}
