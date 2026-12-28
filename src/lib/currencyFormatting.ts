import { currencyPrefix, hasDecimals } from './currencies';

/** The currency of new accounts that do not choose one. */
export const APP_CURRENCY = 'EUR';

const wholeNumbers = new Intl.NumberFormat('en-IE', { maximumFractionDigits: 0 });
const prefixes = new Map<string, string>();

/** In the browser, the account's currency is written on the page's <html> element. */
export function pageCurrency(): string {
  return (typeof document === 'undefined' ? undefined : document.documentElement.dataset.currency) ?? APP_CURRENCY;
}

export function formatCurrencyCents(cents: bigint, currency = pageCurrency()): string {
  let prefix = prefixes.get(currency);
  if (prefix === undefined) {
    prefix = currencyPrefix(currency);
    prefixes.set(currency, prefix);
  }
  const negative = cents < 0n;
  const absolute = negative ? -cents : cents;
  const whole = wholeNumbers.format(absolute / 100n);
  const fraction = String(absolute % 100n).padStart(2, '0');
  const decimals = hasDecimals(currency) || fraction !== '00' ? `.${fraction}` : '';
  return `${negative ? '−' : ''}${prefix}${whole}${decimals}`;
}

export function formatCurrencyAmount(amount: string, currency = pageCurrency()): string {
  const match = /^(-?)(0|[1-9]\d*)(?:\.(\d{1,2}))?$/.exec(amount);
  if (!match) throw new RangeError('Currency amount must be a decimal value with at most two places.');

  const [, sign, whole, fraction = ''] = match;
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  return formatCurrencyCents(sign === '-' ? -cents : cents, currency);
}
