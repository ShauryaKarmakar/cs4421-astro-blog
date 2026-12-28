import { describe, expect, it } from 'vitest';
import {
  findDuplicates,
  readStatement,
  shopKey,
  suggestCategory,
} from '../src/lib/bankStatement';
import { decodeStatement } from '../src/lib/statementFile';
import { transactionsToCsv } from '../src/lib/transactionsCsv';

const REVOLUT = [
  'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance',
  'TOPUP,Current,2026-12-01 09:00:00,2026-12-01 09:00:05,Payment from Jane,200.00,0.00,EUR,COMPLETED,250.00',
  'CARD_PAYMENT,Current,2026-12-02 18:30:00,2026-12-03 10:00:00,Tesco,-23.45,0.00,EUR,COMPLETED,226.55',
  'ATM,Current,2026-12-04 12:00:00,2026-12-04 12:00:01,Cash withdrawal,-20.00,1.00,EUR,COMPLETED,205.55',
  'CARD_PAYMENT,Current,2026-12-05 12:00:00,,Pending shop,-5.00,0.00,EUR,PENDING,',
  'CARD_PAYMENT,Current,2026-12-05 12:00:00,,Declined shop,-5.00,0.00,EUR,REVERTED,',
  'CARD_PAYMENT,Current,2026-12-05 13:00:00,2026-12-05 13:00:00,Dollar shop,-9.00,0.00,USD,COMPLETED,11.00',
  'TRANSFER,Current,2026-12-06 13:00:00,2026-12-06 13:00:00,To pocket EUR Holiday,-10.00,0.00,EUR,COMPLETED,195.55',
  'TRANSFER,Savings,2026-12-06 13:00:00,2026-12-06 13:00:00,To pocket EUR Holiday,10.00,0.00,EUR,COMPLETED,900.00',
].join('\n');

const simple = (...rows: string[]) => ['Date,Description,Amount', ...rows].join('\n');

describe('readStatement', () => {
  it('reads a Revolut export', () => {
    const result = readStatement(REVOLUT);
    expect(
      result.rows.map(({ date, type, amount, description, transfer }) => [
        date, type, amount, description, transfer,
      ]),
    ).toEqual([
      ['2026-12-01', 'income', '200.00', 'Payment from Jane', false],
      ['2026-12-02', 'expense', '23.45', 'Tesco', false],
      ['2026-12-04', 'expense', '21.00', 'Cash withdrawal', false],
      ['2026-12-06', 'expense', '10.00', 'To pocket EUR Holiday', true],
    ]);
    expect(result.skipped).toEqual({ notCompleted: 2, otherCurrency: 1, otherAccount: 1, unreadable: 0 });
    expect(result.balance).toEqual({ amount: '195.55', date: '2026-12-06' });
  });

  it('reads an AIB export, newest first, with separate money in and out columns', () => {
    const result = readStatement(
      [
        'Posted Account, Posted Transactions Date, Description1, Description2, Description3, Debit Amount, Credit Amount,Balance,Posted Currency,Transaction Type,Local Currency Amount,Local Currency',
        '"9332-12345678","22/12/26","VDP-SUPERVALU","LIMERICK","","12.10","","1,087.90",EUR,"Debit","12.10",EUR',
        '"9332-12345678","21/12/26","SUSI GRANT","","","","1,100.00","1,100.00",EUR,"Credit","1,100.00",EUR',
      ].join('\r\n'),
    );
    expect(result.rows.map((row) => [row.date, row.type, row.amount, row.description])).toEqual([
      ['2026-12-22', 'expense', '12.10', 'VDP-SUPERVALU LIMERICK'],
      ['2026-12-21', 'income', '1100.00', 'SUSI GRANT'],
    ]);
    expect(result.balance).toEqual({ amount: '1087.90', date: '2026-12-22' });
  });

  it('uses the latest line for the balance when every line has the same date', () => {
    const newestFirst = 'Date,Details,Debit,Credit,Balance\n01/12/2026,B,5.00,,5.00\n01/12/2026,A,10.00,,10.00';
    const oldestFirst = 'Date,Details,Debit,Credit,Balance\n01/12/2026,A,10.00,,10.00\n01/12/2026,B,5.00,,5.00';
    expect(readStatement(newestFirst).balance?.amount).toBe('5.00');
    expect(readStatement(oldestFirst).balance?.amount).toBe('5.00');
  });

  it('reads an overdrawn balance', () => {
    const csv = 'Date,Details,Debit,Credit,Balance\n01/12/2026,Rent,500.00,,-120.50';
    expect(readStatement(csv).balance).toEqual({ amount: '-120.50', date: '2026-12-01' });
  });

  it('skips lines above the headings and reads semicolons with decimal commas', () => {
    const result = readStatement(
      'Account statement;\nCreated on 1 Dec;\n\nBooking date;Payee;Amount (EUR)\n24.12.2026;"Café; Lidl";-1.234,56\n25.12.2026;Pay;12,5',
    );
    expect(result.rows.map((row) => [row.date, row.type, row.amount, row.description])).toEqual([
      ['2026-12-24', 'expense', '1234.56', 'Café; Lidl'],
      ['2026-12-25', 'income', '12.50', 'Pay'],
    ]);
  });

  it.each([
    ['05/12/2026', '2026-12-05'],
    ['5 Dec 2026', '2026-12-05'],
    ['05-DEC-26', '2026-12-05'],
    ['2026-12-05T10:11:12Z', '2026-12-05'],
  ])('reads the date %s', (written, date) => {
    expect(readStatement(simple(`${written},Shop,-1.00`)).rows[0].date).toBe(date);
  });

  it('reads month-first dates only when the file proves it', () => {
    const rows = readStatement(simple('12/05/2026,A,-1.00', '12/25/2026,B,-1.00')).rows;
    expect(rows.map((row) => row.date)).toEqual(['2026-12-05', '2026-12-25']);
  });

  it.each([
    ['(12.50)', 'expense', '12.50'],
    ['−€12.50', 'expense', '12.50'],
    ['12.50 DR', 'expense', '12.50'],
    ['"1,234.5"', 'income', '1234.50'],
  ])('reads the amount %s', (written, type, amount) => {
    expect(readStatement(simple(`01/12/2026,Shop,${written}`)).rows[0]).toMatchObject({ type, amount });
  });

  it('counts lines it cannot read instead of guessing', () => {
    const result = readStatement(simple('31/02/2026,A,-1.00', '01/12/2026,B,abc', '01/12/2026,C,-1.00'));
    expect(result.rows).toHaveLength(1);
    expect(result.skipped.unreadable).toBe(2);
  });

  it('removes account and card numbers from descriptions', () => {
    const [row] = readStatement(
      simple('01/12/2026,To Sam IE29 AIBK 9311 5212 3456 78 card 5351 **** **** 1234 ref 12345678 Room 12,-1.00'),
    ).rows;
    expect(row.description).toBe('To Sam card ref Room 12');
  });

  it('reads back a file downloaded from UniBudget', () => {
    const csv = transactionsToCsv([
      {
        type: 'expense', amount: '12.50', category: 'Pets', description: '-20% "sale"',
        transactionDate: '2026-12-27', storeName: 'Maxi Zoo',
      },
    ]);
    expect(readStatement(csv).rows[0]).toMatchObject({
      type: 'expense', amount: '12.50', category: 'Pets', description: '-20% "sale" Maxi Zoo', date: '2026-12-27',
    });
  });

  it.each([
    ['', /empty/],
    ['hello\nworld', /a date and an amount/],
    ['%PDF-1.7 abc', /PDF/],
    ['Date,Description,Amount', /no transactions/],
    ['Date,Description,Amount (GBP)\n01/12/2026,A,-1.00', /GBP/],
    ['Date,Description,Amount\n01/12/2026,A,-£1.00', /GBP/],
    ['Date,Description,Amount,Currency\n01/12/2026,A,-1.00,GBP', /GBP/],
  ])('explains why it cannot use %j', (text, message) => {
    expect(() => readStatement(text)).toThrow(message);
  });
});

describe('decodeStatement', () => {
  it('reads UTF-8, Windows and UTF-16 files', () => {
    expect(decodeStatement(new TextEncoder().encode('Café €'))).toBe('Café €');
    expect(decodeStatement(new Uint8Array([0x43, 0x61, 0x66, 0xe9, 0x20, 0x80]))).toBe('Café €');
    expect(decodeStatement(new Uint8Array([0xff, 0xfe, 0x41, 0x00]))).toBe('A');
  });
});

describe('suggestCategory', () => {
  const expense = (description: string) => ({ type: 'expense' as const, description });
  const income = (description: string) => ({ type: 'income' as const, description });

  it.each([
    [expense('VDP-TESCO STORES 3321'), 'Groceries'],
    [expense('Deliveroo'), 'Eating out'],
    [expense('Bus Eireann'), 'Transport'],
    [expense('Netflix.com'), 'Subscriptions'],
    [expense('Business lunch'), 'Other'],
    [expense('Zzz Ltd'), 'Other'],
    [income('SUSI GRANT'), 'Scholarship'],
    [income('Dunnes Stores salary'), 'Job'],
    [income('Tesco refund'), 'Refund'],
    [income('Payment from Jane'), 'Other'],
  ])('puts %j in %s', (row, category) => {
    expect(suggestCategory(row, [])).toBe(category);
  });

  it('follows what the person chose before for the same shop', () => {
    const before = [
      { type: 'expense' as const, category: 'Pets', description: 'TESCO STORES 1111', storeName: null },
      { type: 'expense' as const, category: 'Groceries', description: 'Tesco Stores 2222', storeName: null },
    ];
    expect(suggestCategory(expense('Tesco stores 3333'), before)).toBe('Pets');
    expect(suggestCategory(income('Tesco stores 3333'), before)).toBe('Other');
  });
});

it('sees the same shop behind Bank of Ireland’s daily prefix', () => {
  expect(shopKey('POS04DEC TESCO STORES 12')).toBe(shopKey('POSC28JAN TESCO STORES 99'));
});

describe('findDuplicates', () => {
  const row = (description: string, amount = '3.00') => ({
    date: '2026-12-01', type: 'expense' as const, amount, description,
  });
  const saved = (description: string) => ({
    transactionDate: '2026-12-01', type: 'expense' as const, amount: '3.00', description,
  });

  it('marks as many matching lines as are already saved', () => {
    expect(findDuplicates([row('Coffee'), row('Coffee'), row('Coffee', '4.00')], [saved('Coffee')])).toEqual([
      true, false, false,
    ]);
  });

  it('prefers the line with the same description', () => {
    expect(findDuplicates([row('Bakery'), row('Coffee')], [saved('Coffee')])).toEqual([false, true]);
  });

  it('still matches a payment that was typed in by hand with other words', () => {
    expect(findDuplicates([row('SP COFFEE LTD')], [saved('Morning coffee')])).toEqual([true]);
  });
});
