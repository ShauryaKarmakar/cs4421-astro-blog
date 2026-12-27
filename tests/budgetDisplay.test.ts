import { describe, expect, it } from 'vitest';
import { isBudgetNotSet } from '../src/lib/budgetDisplay';

describe('isBudgetNotSet', () => {
  it('treats a month with no budget and no rollover as not set', () => {
    expect(isBudgetNotSet({ hasBudget: false, availableBudget: '0.00' })).toBe(true);
  });

  it('keeps the budget figures when an amount was carried over', () => {
    expect(isBudgetNotSet({ hasBudget: false, availableBudget: '25.00' })).toBe(false);
    expect(isBudgetNotSet({ hasBudget: false, availableBudget: '-25.00' })).toBe(false);
  });

  it('keeps the budget figures when a budget exists but nothing is available', () => {
    expect(isBudgetNotSet({ hasBudget: true, availableBudget: '0.00' })).toBe(false);
  });
});
