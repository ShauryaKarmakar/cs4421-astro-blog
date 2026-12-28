import { describe, expect, it } from 'vitest';
import { splitTables } from '../src/lib/bankStatement';
import { linesFromPages, type PdfText } from '../src/lib/pdfStatement';
import { convertCents, readHoldings } from '../src/lib/portfolioStatement';

const page = (...lines: [number, string][][]): PdfText[] =>
  lines.flatMap((line, row) =>
    line.map(([x, text]) => ({ text, x, y: 800 - row * 14, width: text.length * 5, height: 10 })),
  );
const right = (edge: number, text: string): [number, string] => [edge - text.length * 5, text];
const today = '2026-12-28';
const short = (result: ReturnType<typeof readHoldings>) =>
  result.holdings.map((item) => [item.name, item.type, item.valueCents, item.investedCents, item.currency]);

describe('investment statements', () => {
  it('reads a PDF that shows only today’s value, in another currency, and ignores the trades below', () => {
    const pages = [page(
      [[40, 'Account Statement']],
      [[40, 'Period'], [140, '01 Dec 2026 - 27 Dec 2026']],
      [[40, 'USD Portfolio breakdown']],
      [[40, 'Symbol'], [100, 'Company'], [250, 'ISIN'], [340, 'Quantity'], [400, 'Price'], [460, 'Value'], [520, '% of Portfolio']],
      [[40, 'AAPL'], [100, 'Apple'], [250, 'US0378331005'], [340, '1.5'], [400, 'US$200'], [460, 'US$300'], [520, '75%']],
      [[40, 'VUSA'], [100, 'Vanguard S&P 500 ETF'], [250, 'IE00B3XXRP09'], [340, '1'], [400, 'US$100.10'], [460, 'US$100.10'], [520, '25%']],
      [[40, 'Total'], [460, 'US$400.10']],
      [[40, 'USD Transactions']],
      [[40, 'Date'], [140, 'Symbol'], [200, 'Type'], [260, 'Quantity'], [330, 'Price'], [400, 'Side'], [460, 'Value'], [520, 'Fees']],
      [[40, '02 Dec 2026'], [140, 'AAPL'], [200, 'Trade'], [260, '1'], [330, 'US$190'], [400, 'Buy'], [460, 'US$190'], [520, 'US$1']],
    )];
    const result = readHoldings([linesFromPages(pages)], 'EUR', today);
    expect(short(result)).toEqual([
      ['Apple', 'Shares', 30000n, null, 'USD'],
      ['Vanguard S&P 500 ETF', 'Funds and ETFs', 10010n, null, 'USD'],
    ]);
    expect(result.date).toBe('2026-12-27');
  });

  it('reads what was paid, whether it is printed, or follows from the gain or the average price', () => {
    const pages = [page(
      [[40, 'Holdings as of 30 November 2026']],
      [[40, 'Security'], right(300, 'Quantity'), right(380, 'Market value'), right(460, 'Cost basis')],
      [[40, 'Global Bond Fund'], right(300, '10'), right(380, '1,050.55'), right(460, '1,000.00')],
    )];
    const result = readHoldings([linesFromPages(pages)], 'EUR', today);
    expect(short(result)).toEqual([['Global Bond Fund', 'Funds and ETFs', 105055n, 100000n, 'EUR']]);
    expect(result.date).toBe('2026-11-30');

    expect(short(readHoldings(splitTables('Name,Shares,Value,Gain/Loss\nAcme,2,80.00,(20.00)\nBeta,1,30.00,5.00\n'), 'EUR', today)))
      .toEqual([['Acme', 'Shares', 8000n, 10000n, 'EUR'], ['Beta', 'Shares', 3000n, 2500n, 'EUR']]);
    expect(short(readHoldings(splitTables('Instrument;Quantity;Average price;Current value\nBitcoin;0,5;100,00;75,00\n'), 'EUR', today)))
      .toEqual([['Bitcoin', 'Crypto', 7500n, 5000n, 'EUR']]);
  });

  it('prefers the column in the person’s own currency', () => {
    const csv = 'Product,Symbol/ISIN,Amount,Closing,Local value,,Value in EUR\nAPPLE INC,US0378331005,2,200.00,USD,400.00,"340,50"\n';
    expect(short(readHoldings(splitTables(csv), 'EUR', today))).toEqual([['APPLE INC', 'Shares', 34050n, null, 'EUR']]);
  });

  it('adds separate purchases of one holding, but not a table that is printed twice', () => {
    const csv = 'Name,Quantity,Value\nAcme,1,10.00\nAcme,2,20.00\n\nName,Quantity,Value\nAcme,1,10.00\nAcme,2,20.00\nTotal,,30.00\n';
    expect(short(readHoldings(splitTables(csv), 'EUR', today))).toEqual([['Acme', 'Shares', 3000n, null, 'EUR']]);
  });

  it('explains when a file has no list of holdings', () => {
    expect(() => readHoldings(splitTables('Date,Description,Amount\n2026-12-01,Shop,-5.00\n'), 'EUR', today)).toThrow(/list of what you own/);
  });

  it('converts at the rate given', () => {
    expect(convertCents(30000n, '0.92')).toBe(27600n);
    expect(convertCents(30000n, 'x')).toBeNull();
    expect(convertCents(30000n, '0')).toBeNull();
  });
});
