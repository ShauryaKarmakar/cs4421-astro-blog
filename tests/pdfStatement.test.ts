import { describe, expect, it } from 'vitest';
import { readTables, StatementError } from '../src/lib/bankStatement';
import { tablesFromPages, type PdfText } from '../src/lib/pdfStatement';

/** Lays out text the way a PDF does: positions only, no rows or columns. */
function page(...lines: [number, string][][]): PdfText[] {
  return lines.flatMap((line, row) =>
    line.map(([x, text]) => ({ text, x, y: 800 - row * 14, width: text.length * 5, height: 10 })),
  );
}
/** Right-aligns money under a heading, as statements do. */
const right = (edge: number, text: string): [number, string] => [edge - text.length * 5, text];

const read = (pages: PdfText[][], options = {}) => readTables(tablesFromPages(pages), options);
const rowsOf = (pages: PdfText[][], options = {}) =>
  read(pages, options).rows.map((row) => [row.date, row.type, row.amount, row.description]);

const BOI_HEAD: [number, string][] = [
  [40, 'Date'], [110, 'Transaction details'], right(380, 'Payments - out'), right(470, 'Payments - in'), right(550, 'Balance'),
];
const BOI = [
  page(
    [[40, 'Your Current Account Statement']],
    [[40, 'Statement date'], [140, '31 Dec 2026']],
    BOI_HEAD,
    [[40, '01 Dec 2026'], [110, 'BALANCE FORWARD'], right(550, '500.00')],
    [[40, '02 Dec 2026'], [110, 'POS01DEC TESCO'], right(380, '25.50')],
    [[110, 'POS01DEC LUAS'], right(380, '4.50'), right(550, '470.00')],
    [[40, '05 Dec 2026'], [110, 'SALARY'], right(470, '1,200.00'), right(550, '1,670.00')],
    [[110, 'SUBTOTAL:'], right(550, '1,670.00')],
  ),
  page(
    BOI_HEAD,
    [[40, '06 Dec 2026'], [110, 'RENT'], right(380, '650.00'), right(550, '1,020.00')],
    [[40, 'Bank of Ireland is regulated by the Central Bank of Ireland.']],
  ),
];

const REV_HEAD: [number, string][] = [[40, 'Date'], [140, 'Description'], [330, 'Money out'], [420, 'Money in'], [500, 'Balance']];
const REVOLUT = [
  page(
    [[40, 'EUR Statement']],
    [[40, 'Product'], [150, 'Opening balance'], [330, 'Money out'], [420, 'Money in'], [500, 'Closing balance']],
    [[40, 'Account (Current Account)'], [170, '€30.00'], [330, '€4.03'], [420, '€20.00'], [500, '€45.97']],
    [[40, 'Pending from 1 December 2026 to 31 December 2026']],
    [[40, 'Start date'], [140, 'Description'], [330, 'Money out'], [420, 'Money in']],
    [[40, '30 Dec 2026'], [140, 'Not settled yet'], [330, '€9.00']],
    [[40, 'Account transactions from 1 December 2026 to 31 December 2026']],
    REV_HEAD,
    [[40, '1 Dec 2026'], [140, 'Lidl'], [330, '€4.03'], [500, '€25.97']],
    [[140, 'To: Lidl Ireland Ltd, Limerick']],
    [[140, 'Card: 535456******1234']],
  ),
  page(
    REV_HEAD,
    [[40, '2 Dec 2026'], [140, 'Payment from Jane'], [420, '€20.00'], [500, '€45.97']],
    [[140, 'From: JANE DOE']],
    [[40, 'Reverted from 1 December 2026 to 31 December 2026']],
    [[40, 'Start date'], [140, 'Description'], [330, 'Money out'], [420, 'Money in']],
    [[40, '3 Dec 2026'], [140, 'Refused shop'], [330, '€70.00']],
  ),
];

describe('PDF statements', () => {
  it('reads Bank of Ireland, where the date appears once a day', () => {
    expect(rowsOf(BOI)).toEqual([
      ['2026-12-02', 'expense', '25.50', 'POS01DEC TESCO'],
      ['2026-12-02', 'expense', '4.50', 'POS01DEC LUAS'],
      ['2026-12-05', 'income', '1200.00', 'SALARY'],
      ['2026-12-06', 'expense', '650.00', 'RENT'],
    ]);
    expect(read(BOI)).toMatchObject({ balance: { amount: '1020.00', date: '2026-12-06' }, balanceGaps: 0 });
  });

  it('reads Revolut, leaving out pending and reverted payments and the summary', () => {
    expect(rowsOf(REVOLUT)).toEqual([
      ['2026-12-01', 'expense', '4.03', 'Lidl'],
      ['2026-12-02', 'income', '20.00', 'Payment from Jane'],
    ]);
    expect(read(REVOLUT)).toMatchObject({
      skipped: { notCompleted: 2 }, balance: { amount: '45.97' }, balanceGaps: 0,
    });
  });

  it('notices when the amounts do not add up to the printed balance', () => {
    const missing = [page(
      BOI_HEAD,
      [[40, '01 Dec 2026'], [110, 'A'], right(380, '10.00'), right(550, '90.00')],
      [[40, '02 Dec 2026'], [110, 'B'], right(380, '10.00'), right(550, '70.00')],
    )];
    expect(read(missing).balanceGaps).toBe(1);
  });

  it('reads a payment written over two lines, and dates without a year', () => {
    const pages = [page(
      [[40, 'Statement period 10 December 2026 to 9 January 2027']],
      [[40, 'Date'], [110, 'Details'], right(380, 'Paid out'), right(470, 'Paid in'), right(550, 'Balance')],
      [[40, '28 Dec'], [110, 'VIS CORNER SHOP']],
      [[110, 'LONDON'], right(380, '3.20')],
      [[40, '03 Jan'], [110, 'WAGES'], right(470, '80.00'), right(550, '176.80')],
      [[110, 'Total'], right(380, '3.20'), right(470, '80.00')],
    )];
    expect(rowsOf(pages)).toEqual([
      ['2026-12-28', 'expense', '3.20', 'VIS CORNER SHOP LONDON'],
      ['2027-01-03', 'income', '80.00', 'WAGES'],
    ]);
  });

  it('reads headings on two lines and one signed amount column', () => {
    const pages = [page(
      [[40, 'Transaction'], [140, 'Description'], [300, 'Amount'], [420, 'Running']],
      [[40, 'Date'], [420, 'Balance']],
      [[40, '12/25/2026'], [140, 'WALMART'], [300, '-$12.50'], [420, '$87.50']],
    )];
    expect(rowsOf(pages, { currency: 'USD' })).toEqual([['2026-12-25', 'expense', '12.50', 'WALMART']]);
  });

  it('puts words that were stored separately back together', () => {
    const pages = [[
      ...page([[40, 'Date'], [140, 'Description'], [330, 'Amount']]),
      { text: '24', x: 40, y: 700, width: 10, height: 10 },
      { text: 'Dec', x: 53, y: 700.4, width: 15, height: 10 },
      { text: '2026', x: 71, y: 700, width: 20, height: 10 },
      { text: 'Corner', x: 140, y: 700, width: 30, height: 10 },
      { text: 'Café', x: 173, y: 700, width: 20, height: 10 },
      { text: '-3.50', x: 335, y: 700, width: 25, height: 10 },
    ]];
    expect(rowsOf(pages)).toEqual([['2026-12-24', 'expense', '3.50', 'Corner Café']]);
  });

  it('lets the person point at the columns when the headings are unknown', () => {
    const pages = [page(
      [[40, 'Wann'], [140, 'Was'], [330, 'Weg'], [420, 'Stand']],
      [[40, '24/12/2026'], [140, 'Kiosk'], right(360, '3.50'), right(450, '96.50')],
      [[40, '25/12/2026'], [140, 'Brot'], right(360, '2.00'), right(450, '94.50')],
    )];
    let error: unknown;
    try {
      read(pages);
    } catch (caught) {
      error = caught;
    }
    expect((error as StatementError).table).toEqual([
      ['24/12/2026', 'Kiosk', '3.50', '96.50'],
      ['25/12/2026', 'Brot', '2.00', '94.50'],
    ]);
  });

  it('counts a payment whose amount is not under any heading, instead of dropping it', () => {
    const pages = [page(
      [[40, 'Date'], [110, 'Details'], right(380, 'Paid out'), right(470, 'Paid in')],
      [[40, '01 Dec 2026'], [110, 'Shop'], right(380, '5.00')],
      [[40, '02 Dec 2026'], [110, 'Far away'], right(230, '7.00')],
    )];
    expect(rowsOf(pages)).toEqual([['2026-12-01', 'expense', '5.00', 'Shop']]);
    expect(read(pages).skipped.unreadable).toBe(1);
  });

  it('reads a statement whose tables use different kinds of amount columns', () => {
    const pages = [page(
      [[40, 'Date'], [110, 'Details'], right(380, 'Amount')],
      [[40, '01 Dec 2026'], [110, 'Card shop'], right(380, '-5.00')],
      [[40, '02 Dec 2026'], [110, 'Refund'], right(380, '3.00')],
    ), page(
      [[40, 'Date'], [110, 'Details'], right(380, 'Paid out'), right(470, 'Paid in')],
      [[40, '03 Dec 2026'], [110, 'Rent'], right(380, '600.00')],
      [[40, '04 Dec 2026'], [110, 'Wages'], right(470, '80.00')],
    )];
    expect(rowsOf(pages)).toEqual([
      ['2026-12-01', 'expense', '5.00', 'Card shop'],
      ['2026-12-02', 'income', '3.00', 'Refund'],
      ['2026-12-03', 'expense', '600.00', 'Rent'],
      ['2026-12-04', 'income', '80.00', 'Wages'],
    ]);
  });

  it('says when a PDF is only a picture, or has no transactions', () => {
    expect(() => tablesFromPages([[]])).toThrow(/scan or a photo/);
    expect(() => tablesFromPages([page([[40, 'Dear customer, thank you for banking with us.']])])).toThrow(/no transactions/i);
  });
});
