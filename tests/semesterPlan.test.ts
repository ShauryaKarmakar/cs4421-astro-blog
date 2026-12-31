import { describe, expect, it } from 'vitest';
import { daysLeft, parseCents, planSemester } from '../src/lib/semesterPlan';

const base = { now: 100_000n, income: [], costs: [], today: '2027-01-04', lastDay: '2027-01-31', currency: 'EUR' };

describe('daysLeft', () => {
  it('counts today and the last day', () => {
    expect(daysLeft('2027-01-04', '2027-01-04')).toBe(1);
    expect(daysLeft('2027-01-04', '2027-01-31')).toBe(28);
  });

  it('is not upset by a leap day or by the clocks changing', () => {
    expect(daysLeft('2028-02-28', '2028-03-01')).toBe(3);
    expect(daysLeft('2027-03-27', '2027-03-29')).toBe(3);
  });

  it('refuses a day that has passed or does not exist', () => {
    expect(daysLeft('2027-01-04', '2027-01-03')).toBeNull();
    expect(daysLeft('2027-01-04', '2027-02-30')).toBeNull();
    expect(daysLeft('2027-01-04', '')).toBeNull();
  });
});

describe('parseCents', () => {
  it('reads amounts with up to two decimals', () => {
    expect(['0', '12', '12.5', '12.50', '.5', '9999999999.99'].map(parseCents))
      .toEqual([0n, 1200n, 1250n, 1250n, 50n, 999_999_999_999n]);
  });

  it('refuses anything else', () => {
    for (const text of ['', '.', '-1', '1.234', '1e3', '1,50', 'ten', '10000000000']) {
      expect(parseCents(text), text).toBeNull();
    }
  });
});

describe('planSemester', () => {
  it('shares what is left over the weeks', () => {
    const plan = planSemester({ ...base, income: [50_000n, 10_000n], costs: [80_000n] });
    expect(plan).toEqual({ days: 28, left: 80_000n, perWeek: 20_000n, end: null, afterBuying: null });
  });

  it('rounds the weekly amount down, so that it never adds up to more than there is', () => {
    expect(planSemester({ ...base, now: 10_000n, lastDay: '2027-01-24' })?.perWeek).toBe(3333n);
    expect(planSemester({ ...base, now: 10_000n, lastDay: '2027-01-24', currency: 'JPY' })?.perWeek).toBe(3300n);
  });

  it('never offers more than there is when less than a week remains', () => {
    expect(planSemester({ ...base, lastDay: '2027-01-06' })?.perWeek).toBe(100_000n);
  });

  it('shows what is short when the costs are higher', () => {
    expect(planSemester({ ...base, costs: [130_000n] })).toMatchObject({ left: -30_000n, perWeek: 0n });
  });

  it('compares with the usual spending', () => {
    expect(planSemester({ ...base, usual: 20_000n })?.end).toBe(20_000n);
    expect(planSemester({ ...base, usual: 30_000n })?.end).toBe(-20_000n);
    expect(planSemester({ ...base, usual: 0n })?.end).toBe(100_000n);
    // Ten days are 1.43 weeks: 142.858 is rounded up.
    expect(planSemester({ ...base, lastDay: '2027-01-13', usual: 10_000n })?.end).toBe(85_714n);
    expect(planSemester({ ...base, lastDay: '2027-01-13', usual: 10_000n, currency: 'JPY' })?.end).toBe(85_700n);
  });

  it('shows the weekly amount after buying one thing', () => {
    expect(planSemester({ ...base, price: 20_000n })?.afterBuying).toEqual({ left: 80_000n, perWeek: 20_000n });
    expect(planSemester({ ...base, price: 120_000n })?.afterBuying).toEqual({ left: -20_000n, perWeek: 0n });
  });

  it('gives no plan without a usable last day', () => {
    expect(planSemester({ ...base, lastDay: '2027-01-03' })).toBeNull();
  });
});
