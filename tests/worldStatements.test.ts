import { describe, expect, it } from 'vitest';
import { readStatement, readTables, StatementError } from '../src/lib/bankStatement';

const lines = (text: string, options = {}) =>
  readStatement(text, options).rows.map((row) => [row.date, row.type, row.amount, row.description]);

describe('banks around the world', () => {
  it.each([
    ['Bank of Ireland', {},
      'Date,Details,Debit,Credit,Balance\n05/12/2026,POS04DEC TESCO,12.10,,\n06/12/2026,SALARY,,900.00,1200.00',
      [['2026-12-05', 'expense', '12.10', 'POS04DEC TESCO'], ['2026-12-06', 'income', '900.00', 'SALARY']]],
    ['Germany', {},
      'Buchungstag;Valutadatum;Zahlungsempfänger*in;Verwendungszweck;Betrag (€)\n24.12.26;24.12.26;REWE;Privat;-1.234,56',
      [['2026-12-24', 'expense', '1234.56', 'REWE']]],
    ['France', {},
      'Date;Libellé;Débit;Crédit\n24/12/2026;CARREFOUR;-12,50;\n24/12/2026;VIREMENT;;100,00',
      [['2026-12-24', 'expense', '12.50', 'CARREFOUR'], ['2026-12-24', 'income', '100.00', 'VIREMENT']]],
    ['Spain', {},
      'Fecha operación;Concepto;Importe;Saldo\n24/12/2026;MERCADONA;-12,50;100,00',
      [['2026-12-24', 'expense', '12.50', 'MERCADONA']]],
    ['Brazil', { currency: 'BRL' },
      'Data,Valor,Identificador,Descrição\n24/12/2026,-12.50,abc-1,Padaria',
      [['2026-12-24', 'expense', '12.50', 'Padaria']]],
    ['India', { currency: 'INR' },
      'Date,Narration,Value Dat,Debit Amount,Credit Amount,Chq/Ref Number,Closing Balance\n24/12/26,UPI SWIGGY,24/12/26,"1,23,456.50",0.00,0001,"5,00,000.00"',
      [['2026-12-24', 'expense', '123456.50', 'UPI SWIGGY']]],
    ['United States', { currency: 'USD' },
      'Details,Posting Date,Description,Amount,Type,Balance\nDEBIT,12/05/2026,WALMART,-12.50,ACH,$100.00',
      [['2026-12-05', 'expense', '12.50', 'WALMART']]],
    ['Poland', { currency: 'PLN' },
      'Data operacji;Opis;Kwota;Waluta\n2026-12-24;Biedronka;-12,50;PLN',
      [['2026-12-24', 'expense', '12.50', 'Biedronka']]],
    ['Japan', { currency: 'JPY' }, '日付,摘要,お支払金額,お預り金額\n2026/12/4,コンビニ,"1,200",',
      [['2026-12-04', 'expense', '1200.00', 'コンビニ']]],
  ])('reads a statement from %s', (_name, options, text, expected) => {
    expect(lines(text, options)).toEqual(expected);
  });

  it.each([
    ['24 déc. 2026', '2026-12-24'],
    ['24 de dezembro de 2026', '2026-12-24'],
    ['24. März 2026', '2026-03-24'],
    ['Dec 24, 2026', '2026-12-24'],
    ['20261224', '2026-12-24'],
  ])('reads the date %s', (written, date) => {
    expect(lines(`Date;Description;Amount\n${written};A;-1`)[0][0]).toBe(date);
  });

  it.each([
    ['₹ 1,234.50', 'INR', '1234.50'],
    ['R$ 1.234,50', 'BRL', '1234.50'],
    ["CHF 1'234.50", 'CHF', '1234.50'],
    ['1 234,50 zł', 'PLN', '1234.50'],
    ['Rs. 500', 'INR', '500.00'],
  ])('reads the amount %s', (written, currency, amount) => {
    expect(lines(`Date;Description;Amount\n2026-12-24;A;${written}`, { currency })[0][2]).toBe(amount);
  });
});

describe('dates that could be read two ways', () => {
  const text = 'Date,Description,Amount\n05/06/2026,A,-1';
  it('follows the currency and says it is unsure', () => {
    expect(readStatement(text)).toMatchObject({ monthFirst: false, dateOrderUnsure: true });
    expect(readStatement(text, { currency: 'USD' }).rows[0].date).toBe('2026-05-06');
  });
  it('follows the person’s choice', () => {
    expect(readStatement(text, { monthFirst: true }).rows[0].date).toBe('2026-05-06');
  });
  it('is sure when one date settles it', () => {
    expect(readStatement(`${text}\n25/06/2026,B,-1`).dateOrderUnsure).toBe(false);
  });
});

describe('files UniBudget does not recognise', () => {
  const text = '24/12/2026,Kiosk,-3.50,96.50\n25/12/2026,Gift,10.00,106.50';

  it('hands back the table so the person can point at the columns', () => {
    let error: unknown;
    try {
      readStatement(text);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(StatementError);
    expect((error as StatementError).table?.[0]).toEqual(['24/12/2026', 'Kiosk', '-3.50', '96.50']);
  });

  it('reads the columns the person chose', () => {
    const columns = { date: 0, description: 1, amount: 2, debit: -1, credit: -1, balance: 3 };
    const result = readStatement(text, { columns });
    expect(result.rows.map((row) => row.amount)).toEqual(['3.50', '10.00']);
    expect(result.balance).toEqual({ amount: '106.50', date: '2026-12-25' });
  });

  it('does not count headings as unreadable lines', () => {
    const columns = { date: 0, description: 1, amount: -1, debit: 2, credit: 3, balance: -1 };
    const result = readTables([[['Wann', 'Was', 'Weg', 'Da'], ['24/12/2026', 'Kiosk', '3.50', '']]], { columns });
    expect(result.rows[0]).toMatchObject({ type: 'expense', amount: '3.50' });
    expect(result.skipped.unreadable).toBe(0);
  });
});

describe('the currency of the file', () => {
  it('names the currency found, so the account can be switched', () => {
    try {
      readStatement('Date,Description,Amount (GBP)\n01/12/2026,A,-1');
      expect.unreachable();
    } catch (error) {
      expect((error as StatementError).currency).toBe('GBP');
    }
  });
  it('accepts a dollar sign for any dollar currency', () => {
    expect(lines('Date,Description,Amount\n24/12/2026,A,-$1.00', { currency: 'AUD' })).toHaveLength(1);
  });
});
