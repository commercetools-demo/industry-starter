import { describe, expect, it, vi } from 'vitest';
import { CilError, CilUserError, cilErrorToApp, userErrorToApp } from '@/lib/cil/errors';

const row = (code: string) => {
  const e = userErrorToApp(code);
  return { code: e.code, status: e.status, domain: (e as CilUserError).domainCode };
};

describe('CIL error mapping', () => {
  it.each(['UNKNOWN_SKU', 'LIST_NOT_FOUND', 'ADDRESS_NOT_FOUND', 'ORDER_NOT_FOUND'])('%s answers not_found', (c) => {
    expect(row(c)).toEqual({ code: 'not_found', status: 404, domain: undefined });
  });
  it.each(['CUSTOMER_NOT_FOUND', 'NOT_AUTHORIZED'])('%s answers unauthorized', (c) => {
    expect(row(c)).toEqual({ code: 'unauthorized', status: 401, domain: undefined });
  });
  it('FORBIDDEN_ACTION answers forbidden', () => {
    expect(row('FORBIDDEN_ACTION')).toEqual({ code: 'forbidden', status: 403, domain: undefined });
  });
  it.each(['INVALID_INPUT', 'INVALID_QUANTITY', 'INVALID_COUNTRY'])('%s answers validation_failed', (c) => {
    expect(row(c)).toEqual({ code: 'validation_failed', status: 422, domain: undefined });
  });
  it('INVALID_CURRENT_PASSWORD carries the domain code the password route answers today', () => {
    expect(row('INVALID_CURRENT_PASSWORD')).toEqual({ code: 'validation_failed', status: 400, domain: 'current_password_invalid' });
  });
  it('PRICE_NOT_AVAILABLE carries the domain code price_unavailable', () => {
    expect(row('PRICE_NOT_AVAILABLE')).toEqual({ code: 'validation_failed', status: 422, domain: 'price_unavailable' });
  });
  it('an unknown code answers internal_error and is logged by code only', () => {
    const spy = vi.spyOn(console, 'info').mockImplementation(() => {});
    expect(row('SOMETHING_NEW')).toEqual({ code: 'internal_error', status: 500, domain: undefined });
    expect(spy).toHaveBeenCalledWith(JSON.stringify({ evt: 'cil_unmapped_user_error', code: 'SOMETHING_NEW' }));
    spy.mockRestore();
  });
  it('an unauthenticated CilError answers 401', () => {
    const e = cilErrorToApp(new CilError('unauthenticated', 401));
    expect([e.code, e.status]).toEqual(['unauthorized', 401]);
  });
  it('a timeout CilError answers 503 upstream_unavailable', () => {
    const e = cilErrorToApp(new CilError('timeout'));
    expect([e.code, e.status]).toEqual(['upstream_unavailable', 503]);
  });
});
