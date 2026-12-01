// X0: proxy-safe. No 'server-only', no next/headers, no @/lib/env (proxy.ts imports this through shopper-upkeep, X1-07).
// Reads process.env directly, like lib/session-reconcile.ts.

export const CIL_DOMAIN_NAMES = ['session', 'catalog', 'lists', 'account', 'stores', 'reviews', 'subscriptions'] as const;
export type CilDomain = (typeof CIL_DOMAIN_NAMES)[number];

const DEFAULT_REGION = 'us-central1.gcp';
const DEFAULT_ENVIRONMENT = 'main';

/** The CIL_DOMAINS entries. Throws Error naming the unknown entry. */
export function parseCilDomains(raw: string | undefined): CilDomain[] {
  const names = (raw ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const name of names) {
    if (!(CIL_DOMAIN_NAMES as readonly string[]).includes(name)) {
      throw new Error(`Unknown CIL_DOMAINS entry "${name}". Allowed: ${CIL_DOMAIN_NAMES.join(', ')}`);
    }
  }
  return names as CilDomain[];
}

const trimSlash = (s: string) => s.replace(/\/+$/, '');

/** Identity base URL (no trailing slash) and GraphQL URL from the CIL_* variables. Throws Error('cil_not_configured') without CIL_PROJECT_KEY. */
export function cilUrlsFromEnv(env: Record<string, string | undefined> = process.env): { identity: string; graphql: string } {
  const key = env.CIL_PROJECT_KEY?.trim();
  if (!key) throw new Error('cil_not_configured');
  const region = env.CIL_REGION?.trim() || DEFAULT_REGION;
  const environment = env.CIL_ENVIRONMENT?.trim() || DEFAULT_ENVIRONMENT;
  const production = env.NODE_ENV === 'production';
  const authOverride = production ? undefined : env.CIL_AUTH_URL?.trim();
  const graphqlOverride = production ? undefined : env.CIL_GRAPHQL_URL?.trim();
  return {
    identity: trimSlash(authOverride || `https://auth.integration-layer.${region}.commercetools.com/${key}/${environment}`),
    graphql: trimSlash(graphqlOverride || `https://graphql.integration-layer.${region}.commercetools.com/${key}/${environment}/graphql`),
  };
}
