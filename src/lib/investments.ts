import { amountInCents } from './financialCalculations';
import { isValidDate } from './validDate';

export const INVESTMENT_TYPES = [
  'Funds and ETFs', 'Shares', 'Crypto', 'Pension', 'Bonds', 'Property', 'Other',
] as const;

export interface InvestmentValue {
  date: string;
  /** Everything put in up to this day. */
  invested: string;
  value: string;
}

export interface Investment {
  id: string;
  name: string;
  type: string;
  /** Oldest first. */
  history: InvestmentValue[];
}

export interface InvestmentInput extends InvestmentValue {
  name: string;
  type: string;
}

const amountPattern = /^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/;
const fields = ['name', 'type', 'invested', 'value', 'date'];

export function parseInvestmentInput(
  input: unknown,
): { valid: true; value: InvestmentInput } | { valid: false; error: string } {
  const fail = (error: string) => ({ valid: false as const, error });
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return fail('Send one investment.');
  const body = input as Record<string, unknown>;
  if (Object.keys(body).some((key) => !fields.includes(key))) return fail('Request contains an unsupported field.');

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 100) return fail('Enter a name of up to 100 characters.');
  const { type, invested, value, date } = body;
  if (!INVESTMENT_TYPES.some((known) => known === type)) return fail('Choose a type from the list.');
  for (const amount of [invested, value]) {
    if (typeof amount !== 'string' || !amountPattern.test(amount)) {
      return fail('Amounts must be zero or more, with up to two decimal places.');
    }
  }
  if (typeof date !== 'string' || !isValidDate(date)) return fail('Enter a valid date.');
  // A day's allowance, because it may already be tomorrow where the person is.
  if (Date.parse(date) > Date.now() + 86_400_000) return fail('The date cannot be in the future.');
  return { valid: true, value: { name, type: type as string, invested: invested as string, value: value as string, date } };
}

export function gainOf(investedCents: bigint, valueCents: bigint): { cents: bigint; percent: string | null } {
  const cents = valueCents - investedCents;
  if (investedCents === 0n) return { cents, percent: null };
  const absolute = cents < 0n ? -cents : cents;
  // Tenths of a percent, rounded.
  const tenths = (absolute * 2000n + investedCents) / (investedCents * 2n);
  return { cents, percent: `${tenths / 10n}.${tenths % 10n}` };
}

export function summariseInvestments(investments: readonly Investment[]) {
  let investedCents = 0n;
  let valueCents = 0n;
  const types = new Map<string, bigint>();
  for (const { type, history } of investments) {
    const latest = history.at(-1);
    if (!latest) continue;
    const cents = amountInCents(latest.value);
    investedCents += amountInCents(latest.invested);
    valueCents += cents;
    types.set(type, (types.get(type) ?? 0n) + cents);
  }
  const byType = [...types]
    .map(([type, cents]) => ({ type, cents }))
    .sort((a, b) => (a.cents === b.cents ? a.type.localeCompare(b.type) : a.cents > b.cents ? -1 : 1));
  return { investedCents, valueCents, byType };
}

export interface TimelinePoint {
  date: string;
  investedCents: bigint;
  valueCents: bigint;
}

/** The totals on every day something was updated. */
export function valueOverTime(investments: readonly Investment[]): TimelinePoint[] {
  const dates = [...new Set(investments.flatMap(({ history }) => history.map(({ date }) => date)))].sort();
  return dates.map((date) => {
    const point = { date, investedCents: 0n, valueCents: 0n };
    for (const { history } of investments) {
      const known = history.findLast((entry) => entry.date <= date);
      if (!known) continue;
      point.investedCents += amountInCents(known.invested);
      point.valueCents += amountInCents(known.value);
    }
    return point;
  });
}
