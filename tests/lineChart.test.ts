import { expect, it } from 'vitest';
import { axisTicks } from '../src/lib/lineChart';

it('covers the values with a few round steps', () => {
  expect(axisTicks(1000, 1280)).toEqual([1000, 1100, 1200, 1300]);
  expect(axisTicks(0, 0)).toEqual([0]);
  expect(axisTicks(95, 95)).toEqual([95]);
  expect(axisTicks(12, 9_999_999_999).length).toBeLessThan(8);
});
