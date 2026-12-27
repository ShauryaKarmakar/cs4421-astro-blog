import { describe, expect, it } from 'vitest';
import {
  generateRecoveryCode,
  hashRecoveryCode,
  normalizeRecoveryCode,
} from '../src/lib/recoveryCode';

describe('recovery codes', () => {
  it('generates distinct, readable codes', () => {
    const codes = new Set(Array.from({ length: 200 }, generateRecoveryCode));
    expect(codes.size).toBe(200);
    for (const code of codes) expect(code).toMatch(/^([2-9A-HJKMNP-TV-Z]{4}-){4}[2-9A-HJKMNP-TV-Z]{4}$/);
  });

  it('accepts a code typed in lower case or without dashes', () => {
    const code = generateRecoveryCode();
    const typed = ` ${code.toLowerCase().replaceAll('-', ' ')} `;
    expect(hashRecoveryCode(typed)).toBe(hashRecoveryCode(code));
  });

  it.each([undefined, 7, '', 'ABCD', 'O000-0000-0000-0000-0000', 'A'.repeat(500)])(
    'rejects %s',
    (input) => {
      expect(normalizeRecoveryCode(input)).toBeNull();
    },
  );
});
