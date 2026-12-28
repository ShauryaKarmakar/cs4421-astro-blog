import { describe, expect, it } from 'vitest';
import { CURRENCIES, currencyForRegion, currencyName, isCurrency } from '../src/lib/currencies';
import {
  APP_CURRENCY,
  formatCurrencyAmount,
  formatCurrencyCents,
} from '../src/lib/currencyFormatting';

describe('single-currency EUR formatting', () => {
  it('identifies EUR as the application currency', () => {
    expect(APP_CURRENCY).toBe('EUR');
  });

  it.each([
    ['0.01', '€0.01'],
    ['1234.5', '€1,234.50'],
    ['-0.01', '−€0.01'],
  ])('formats the decimal amount %s as %s without floating-point conversion', (amount, expected) => {
    expect(formatCurrencyAmount(amount)).toBe(expected);
  });

  it('formats signed minor units consistently', () => {
    expect(formatCurrencyCents(123450n)).toBe('€1,234.50');
    expect(formatCurrencyCents(-1n)).toBe('−€0.01');
  });

  it('rejects amounts that are not valid decimal currency values', () => {
    expect(() => formatCurrencyAmount('1.001')).toThrow(RangeError);
    expect(() => formatCurrencyAmount('1e3')).toThrow(RangeError);
  });
});

describe('other currencies', () => {
  it.each([
    ['1234.5', 'GBP', '£1,234.50'],
    ['-1234.5', 'USD', '−$1,234.50'],
    ['1234.5', 'BRL', 'R$1,234.50'],
    ['1234.5', 'INR', '₹1,234.50'],
    ['1234', 'JPY', '¥1,234'],
  ])('shows %s in %s', (amount, currency, expected) => {
    expect(formatCurrencyAmount(amount, currency)).toBe(expected);
  });

  it('keeps letters apart from the number', () => {
    expect(formatCurrencyAmount('5', 'CHF').replace(/\u00a0/g, ' ')).toBe('CHF 5.00');
  });

  it('offers only currencies that amounts can be stored in', () => {
    expect(isCurrency('EUR')).toBe(true);
    expect(isCurrency('KWD')).toBe(false); // Three decimal places.
    expect(isCurrency('eur')).toBe(false);
    for (const code of CURRENCIES) expect(currencyName(code), code).not.toBe(code);
  });

  it('guesses a currency from the region', () => {
    expect(currencyForRegion('IE')).toBe('EUR');
    expect(currencyForRegion('IN')).toBe('INR');
    expect(currencyForRegion('ZZ')).toBeUndefined();
  });
});
