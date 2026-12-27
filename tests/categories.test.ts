import { describe, expect, it } from 'vitest';
import { canonicalCategory, categoryOptions, spendingByCategory } from '../src/lib/categories';

const expense = (category: string, amount: string, transactionDate = '2026-12-10') => ({
  type: 'expense' as const,
  category,
  amount,
  transactionDate,
});

describe('categories', () => {
  it('reuses an existing spelling', () => {
    expect(canonicalCategory('  eating   OUT ', ['Eating out'])).toBe('Eating out');
    expect(canonicalCategory('grocery', [])).toBe('Groceries');
    expect(canonicalCategory(' Pet food ', ['Groceries'])).toBe('Pet food');
  });

  it('lists presets, then own categories of the same type once', () => {
    const options = categoryOptions('expense', [
      expense('grocery', '1.00'),
      expense('Pets', '1.00'),
      expense('pets', '1.00'),
      { type: 'income', category: 'Tutoring' },
    ]);
    expect(options.filter((name) => name.toLowerCase() === 'pets')).toEqual(['Pets']);
    expect(options).not.toContain('grocery');
    expect(options).not.toContain('Tutoring');
  });

  it('adds up only this month’s past expenses and merges spellings', () => {
    expect(
      spendingByCategory(
        [
          expense('Groceries', '10.50'),
          expense('grocery', '4.50'),
          expense('Rent', '45.00'),
          expense('Rent', '500.00', '2026-11-30'),
          expense('Rent', '500.00', '2026-12-28'),
          { ...expense('Job', '900.00'), type: 'income' },
        ],
        '2026-12-27',
      ),
    ).toEqual([
      { category: 'Rent', cents: 4500n, percent: 75 },
      { category: 'Groceries', cents: 1500n, percent: 25 },
    ]);
  });

  it('combines the smallest categories beyond the limit', () => {
    const spending = spendingByCategory(
      [expense('A', '5'), expense('B', '4'), expense('C', '3'), expense('D', '2')],
      '2026-12-27',
      3,
    );
    expect(spending.map(({ category, cents }) => [category, cents])).toEqual([
      ['A', 500n],
      ['B', 400n],
      ['Everything else', 500n],
    ]);
  });

  it('returns nothing without spending', () => {
    expect(spendingByCategory([], '2026-12-27')).toEqual([]);
  });
});
