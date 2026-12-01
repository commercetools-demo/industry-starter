import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '@/lib/errors';
import { EnvError, parseEnv } from '@/lib/env';
import { CIL_DOMAIN_NAMES, cilEnabled, cilUrls } from '@/lib/cil/config';
import { cilUrlsFromEnv } from '@/lib/cil/urls';

const CTP = {
  CTP_PROJECT_KEY: 'malva-test',
  EXPECTED_PROJECT_KEY: 'malva-test',
  CTP_AUTH_URL: 'https://auth.example.com',
  CTP_API_URL: 'https://api.example.com',
  CTP_CLIENT_ID: 'client-id-placeholder',
  CTP_CLIENT_SECRET: 'client-secret-placeholder',
  CTP_SCOPES: 'view_products:malva-test',
  SESSION_SECRET: 'x'.repeat(40),
};

beforeEach(() => {
  for (const [k, v] of Object.entries(CTP)) vi.stubEnv(k, v);
});
afterEach(() => vi.unstubAllEnvs());

describe('CIL configuration', () => {
  it('every domain is off when CIL_DOMAINS is empty', () => {
    vi.stubEnv('CIL_DOMAINS', '');
    for (const d of CIL_DOMAIN_NAMES) expect(cilEnabled(d)).toBe(false);
    vi.stubEnv('CIL_DOMAINS', 'catalog, stores');
    expect(cilEnabled('catalog')).toBe(true);
    expect(cilEnabled('stores')).toBe(true);
    expect(cilEnabled('lists')).toBe(false);
  });

  it('an unknown domain name fails with a clear message', () => {
    expect(() => parseEnv({ ...CTP, CIL_DOMAINS: 'catalog,shop' })).toThrow(EnvError);
    expect(() => parseEnv({ ...CTP, CIL_DOMAINS: 'catalog,shop' })).toThrow(/Unknown CIL_DOMAINS entry "shop"/);
    vi.stubEnv('CIL_DOMAINS', 'shop');
    expect(() => cilEnabled('catalog')).toThrow(/shop/);
  });

  it('a project key different from CTP_PROJECT_KEY is refused as wrong_project', () => {
    vi.stubEnv('CIL_PROJECT_KEY', 'other-project');
    try {
      cilUrls();
      throw new Error('did not throw');
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).code).toBe('wrong_project');
      expect((e as AppError).status).toBe(500);
    }
    vi.stubEnv('CIL_PROJECT_KEY', '');
    expect(() => cilUrls()).toThrow(AppError);
    vi.stubEnv('CIL_PROJECT_KEY', 'malva-test');
    expect(cilUrls().graphql).toBe('https://graphql.integration-layer.us-central1.gcp.commercetools.com/malva-test/main/graphql');
  });

  it('URL overrides are ignored in production', () => {
    const base = { CIL_PROJECT_KEY: 'p', CIL_AUTH_URL: 'http://localhost:4020/p/main/', CIL_GRAPHQL_URL: 'http://localhost:4020/p/main/graphql' };
    expect(cilUrlsFromEnv({ ...base, NODE_ENV: 'development' })).toEqual({
      identity: 'http://localhost:4020/p/main',
      graphql: 'http://localhost:4020/p/main/graphql',
    });
    expect(cilUrlsFromEnv({ ...base, NODE_ENV: 'production' })).toEqual({
      identity: 'https://auth.integration-layer.us-central1.gcp.commercetools.com/p/main',
      graphql: 'https://graphql.integration-layer.us-central1.gcp.commercetools.com/p/main/graphql',
    });
  });

  it('cilUrlsFromEnv without a project key throws cil_not_configured', () => {
    expect(() => cilUrlsFromEnv({})).toThrow('cil_not_configured');
  });
});
