import { describe, expect, it } from 'vitest';
import { toAppMoney, toMinorUnits } from '@/lib/cil/money';
import { brandFromCil, brandToCil, fulfilmentFromCil } from '@/lib/cil/enums';

describe('CIL money', () => {
  it('14.95 USD is 1495', () => {
    expect(toMinorUnits('14.95', 'USD')).toBe(1495);
    expect(toAppMoney({ amount: '14.95', currencyCode: 'CAD' })).toEqual({ centAmount: 1495, currencyCode: 'CAD' });
  });
  it('0.00 is 0', () => expect(toMinorUnits('0.00', 'USD')).toBe(0));
  it('1234.5 is 123450 (one fraction digit)', () => expect(toMinorUnits('1234.5', 'USD')).toBe(123450));
  it('159 is 15900 (no fraction)', () => expect(toMinorUnits('159', 'USD')).toBe(15900));
  it('-3.10 is -310', () => expect(toMinorUnits('-3.10', 'USD')).toBe(-310));
  it('a malformed amount throws', () => {
    for (const bad of ['1,99', '', '1.234']) expect(() => toMinorUnits(bad, 'USD')).toThrow();
  });
  it('EUR throws', () => expect(() => toMinorUnits('1.00', 'EUR')).toThrow());
});

describe('CIL enums', () => {
  it('malvacoffee maps to malva-coffee and back', () => {
    expect(brandFromCil('malvacoffee')).toBe('malva-coffee');
    expect(brandFromCil('malvadrinks')).toBe('malva-drinks');
    expect(brandToCil('malva-coffee')).toBe('malvacoffee');
    expect(brandToCil('malva-drinks')).toBe('malvadrinks');
  });
  it('an unknown brand maps to undefined', () => {
    expect(brandFromCil('other')).toBeUndefined();
    expect(brandFromCil(null)).toBeUndefined();
  });
  it('fulfilment maps case-insensitively and rejects unknown values', () => {
    expect(fulfilmentFromCil('COLLECT')).toBe('collect');
    expect(fulfilmentFromCil('x')).toBeUndefined();
  });
});
