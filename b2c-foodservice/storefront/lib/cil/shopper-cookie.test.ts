// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeShopperCookie, encodeShopperCookie, shopperCookieOptions, type ShopperCookie } from '@/lib/cil/shopper-cookie';

const SECRET = 'x'.repeat(40);
const COOKIE: ShopperCookie = { v: 1, token: 'tok', exp: 2_000_000_000, cid: 'cust-1', market: { locale: 'en-US', currency: 'USD', country: 'US' } };

afterEach(() => vi.unstubAllEnvs());

describe('shopper cookie', () => {
  it('a cookie round-trips', async () => {
    const v = await encodeShopperCookie(COOKIE, SECRET);
    expect(await decodeShopperCookie(v, SECRET)).toEqual(COOKIE);
  });
  it('an expired cookie still decodes (the caller decides what expired means)', async () => {
    const v = await encodeShopperCookie({ ...COOKIE, exp: 5 }, SECRET);
    expect((await decodeShopperCookie(v, SECRET))?.exp).toBe(5);
  });
  it('a tampered cookie decodes to null', async () => {
    const v = await encodeShopperCookie(COOKIE, SECRET);
    const [h, p, s] = v.split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url').toString()), cid: 'other' })).toString('base64url');
    expect(await decodeShopperCookie(`${h}.${forged}.${s}`, SECRET)).toBeNull();
    expect(await decodeShopperCookie('not-a-jwt', SECRET)).toBeNull();
    expect(await decodeShopperCookie(undefined, SECRET)).toBeNull();
  });
  it('a cookie signed with another secret decodes to null', async () => {
    const v = await encodeShopperCookie(COOKIE, 'y'.repeat(40));
    expect(await decodeShopperCookie(v, SECRET)).toBeNull();
  });
  it('maxAge is the remaining lifetime and never negative', () => {
    expect(shopperCookieOptions(1100, 1000).maxAge).toBe(100);
    expect(shopperCookieOptions(900, 1000).maxAge).toBe(0);
  });
  it('secure is false only in development', () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(shopperCookieOptions(2, 1).secure).toBe(false);
    vi.stubEnv('NODE_ENV', 'production');
    expect(shopperCookieOptions(2, 1).secure).toBe(true);
    vi.stubEnv('NODE_ENV', 'test');
    expect(shopperCookieOptions(2, 1).secure).toBe(true);
  });
});
