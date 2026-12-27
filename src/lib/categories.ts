import { amountInCents } from './financialCalculations';

export type TransactionType = 'income' | 'expense';

export const PRESET_CATEGORIES: Record<TransactionType, readonly string[]> = {
  expense: [
    'Groceries', 'Eating out', 'Rent', 'Bills', 'Transport', 'Study', 'Health',
    'Clothing', 'Entertainment', 'Subscriptions', 'Travel', 'Other',
  ],
  income: ['Family support', 'Job', 'Scholarship', 'Student loan', 'Gift', 'Refund', 'Other'],
};

// Alternative spellings that mean one of the presets.
const ALIASES = new Map([['grocery', 'Groceries']]);

const keyOf = (category: string): string => category.trim().replace(/\s+/g, ' ').toLowerCase();

/** Returns the existing spelling of a category, so `food` and `Food` stay together. */
export function canonicalCategory(category: string, known: readonly string[]): string {
  const key = keyOf(category);
  return (
    ALIASES.get(key) ??
    known.find((candidate) => keyOf(candidate) === key) ??
    category.trim().replace(/\s+/g, ' ')
  );
}

interface CategorizedTransaction {
  type: TransactionType;
  category: string;
}

/** Presets first, then the person's own categories for that type, without duplicates. */
export function categoryOptions(
  type: TransactionType,
  transactions: readonly CategorizedTransaction[],
): string[] {
  const options = [...PRESET_CATEGORIES[type]];
  const own: string[] = [];
  for (const transaction of transactions) {
    if (transaction.type !== type) continue;
    const name = canonicalCategory(transaction.category, [...options, ...own]);
    if (!options.includes(name) && !own.includes(name)) own.push(name);
  }
  return [...options, ...own.sort((a, b) => a.localeCompare(b))];
}

/** Every category in use, once each whatever its spelling, in alphabetical order. */
export function usedCategories(transactions: readonly CategorizedTransaction[]): string[] {
  const names: string[] = [];
  for (const { type, category } of transactions) {
    const name = canonicalCategory(category, [...PRESET_CATEGORIES[type], ...names]);
    if (!names.includes(name)) names.push(name);
  }
  return names.sort((a, b) => a.localeCompare(b));
}

export interface CategorySpending {
  category: string;
  cents: bigint;
  /** Share of the month's spending, rounded to a whole percent. */
  percent: number;
}

/** This month's expenses up to today, largest first. Extra categories are combined. */
export function spendingByCategory(
  transactions: readonly (CategorizedTransaction & { amount: string; transactionDate: string })[],
  today: string,
  limit = 6,
): CategorySpending[] {
  const totals = new Map<string, bigint>();
  let total = 0n;
  for (const transaction of transactions) {
    if (
      transaction.type !== 'expense' ||
      transaction.transactionDate > today ||
      transaction.transactionDate.slice(0, 7) !== today.slice(0, 7)
    ) continue;
    const name = canonicalCategory(transaction.category, [
      ...PRESET_CATEGORIES.expense,
      ...totals.keys(),
    ]);
    const cents = amountInCents(transaction.amount);
    totals.set(name, (totals.get(name) ?? 0n) + cents);
    total += cents;
  }

  const sorted = [...totals].sort((a, b) => (a[1] === b[1] ? 0 : a[1] > b[1] ? -1 : 1));
  const shown = sorted.length > limit ? sorted.slice(0, limit - 1) : sorted;
  const rest = sorted.slice(shown.length).reduce((sum, [, cents]) => sum + cents, 0n);
  if (rest > 0n) shown.push(['Everything else', rest]);
  return shown.map(([category, cents]) => ({
    category,
    cents,
    percent: Math.round(Number((cents * 10_000n) / total) / 100),
  }));
}
