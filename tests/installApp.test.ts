import { expect, it } from 'vitest';
import { deviceKind } from '../src/lib/installApp';

it.each([
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)', 5, 'ios'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', 5, 'ios'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', 0, 'computer'],
  ['Mozilla/5.0 (Linux; Android 16; Pixel 10) Chrome', 5, 'android'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10, 'computer'],
] as const)('tells which steps to show for %s', (agent, touchPoints, device) => {
  expect(deviceKind(agent, touchPoints)).toBe(device);
});
