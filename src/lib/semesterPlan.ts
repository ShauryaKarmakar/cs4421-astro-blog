import { hasDecimals } from './currencies';
import { isValidDate } from './validDate';

const DAY = 86_400_000;

export interface SemesterInput {
  now: bigint;
  income: bigint[];
  costs: bigint[];
  today: string;
  lastDay: string;
  currency: string;
  /** What the person usually spends in a week. */
  usual?: bigint;
  /** The price of one thing they might buy. */
  price?: bigint;
}

export interface SemesterPlan {
  days: number;
  /** Below zero when the costs are more than the money. */
  left: bigint;
  perWeek: bigint;
  /** What remains on the last day after the usual spending. */
  end: bigint | null;
  afterBuying: { left: bigint; perWeek: bigint } | null;
}

/** Days from today to the last day, counting both. */
export function daysLeft(today: string, lastDay: string): number | null {
  if (!isValidDate(today) || !isValidDate(lastDay) || lastDay < today) return null;
  return Math.round((Date.parse(lastDay) - Date.parse(today)) / DAY) + 1;
}

/** An amount as typed, in cents. */
export function parseCents(text: string): bigint | null {
  const match = /^(\d{0,10})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match || (!match[1] && !match[2])) return null;
  return BigInt(match[1] || '0') * 100n + BigInt((match[2] ?? '').padEnd(2, '0'));
}

const total = (amounts: bigint[]): bigint => amounts.reduce((sum, amount) => sum + amount, 0n);

export function planSemester({ now, income, costs, today, lastDay, currency, usual, price }: SemesterInput): SemesterPlan | null {
  const days = daysLeft(today, lastDay);
  if (days === null) return null;

  const smallest = hasDecimals(currency) ? 1n : 100n;
  // Rounded down, and never more than there is when less than a week remains.
  const weekly = (left: bigint): bigint =>
    left <= 0n ? 0n : (left * 7n) / BigInt(Math.max(days, 7)) / smallest * smallest;

  const left = now + total(income) - total(costs);
  // Rounded up, so that the plan never promises too much.
  const spent = usual === undefined ? null : (usual * BigInt(days) + 7n * smallest - 1n) / (7n * smallest) * smallest;
  return {
    days,
    left,
    perWeek: weekly(left),
    end: spent === null ? null : left - spent,
    afterBuying: price === undefined ? null : { left: left - price, perWeek: weekly(left - price) },
  };
}
