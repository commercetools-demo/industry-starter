// X0: proxy-safe and client-safe (types only). String arithmetic: CIL's Money.amount is a decimal string (DX-09).
import type { Money } from '@/lib/types';

const AMOUNT = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;
const CURRENCIES = new Set(['USD', 'CAD']);

/** "14.95" + "USD" is 1495. Throws on a malformed amount or a currency other than USD and CAD. */
export function toMinorUnits(amount: string, currencyCode: string): number {
  if (!CURRENCIES.has(currencyCode)) throw new Error(`cil_money_currency:${currencyCode}`);
  const m = AMOUNT.exec(amount);
  if (!m) throw new Error('cil_money_malformed');
  const [, sign, whole, frac = ''] = m;
  const minor = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return sign === '-' && minor !== 0 ? -minor : minor;
}

/** CIL Money to app Money. */
export function toAppMoney(m: { amount: string; currencyCode: string }): Money {
  return { centAmount: toMinorUnits(m.amount, m.currencyCode), currencyCode: m.currencyCode };
}
