interface BudgetState {
  hasBudget: boolean;
  availableBudget: string;
}

/**
 * True when there is no budget for the month and nothing carried over, so the
 * month cannot meaningfully be "over budget" however much was spent.
 */
export function isBudgetNotSet(budget: BudgetState): boolean {
  return !budget.hasBudget && budget.availableBudget === '0.00';
}
