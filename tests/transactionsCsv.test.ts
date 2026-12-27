import { describe, expect, it } from 'vitest';
import { usedCategories } from '../src/lib/categories';
import { transactionsToCsv } from '../src/lib/transactionsCsv';

const row = {
  type: 'expense' as const,
  amount: '12.50',
  category: 'Groceries',
  description: 'Milk, "fresh"',
  transactionDate: '2026-12-27',
  storeName: 'Tesco',
};

describe('transactionsToCsv', () => {
  it('quotes text and signs amounts', () => {
    const csv = transactionsToCsv([
      row,
      { ...row, type: 'income', amount: '900.00', description: '', storeName: null },
    ]);
    expect(csv.split('\r\n')).toEqual([
      '\uFEFFDate,Type,Category,Description,Store or payer,Amount (EUR)',
      '2026-12-27,Expense,Groceries,"Milk, ""fresh""",Tesco,-12.50',
      '2026-12-27,Income,Groceries,,,900.00',
      '',
    ]);
  });

  it.each(['=1+1', '+1', '-1', '@SUM(A1)'])('does not let %s run as a formula', (description) => {
    expect(transactionsToCsv([{ ...row, description }])).toContain(`,'${description},`);
  });
});

describe('usedCategories', () => {
  it('lists each category once whatever its spelling', () => {
    const names = ['grocery', 'Pets', 'Groceries', 'pets'];
    expect(usedCategories(names.map((category) => ({ type: 'expense' as const, category })))).toEqual([
      'Groceries',
      'Pets',
    ]);
  });
});
