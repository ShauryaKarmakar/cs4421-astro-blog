import { createHash, randomInt } from 'node:crypto';

// No 0/O, 1/I/L or U, so a handwritten code can be read back reliably.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const GROUPS = 5;
const GROUP_LENGTH = 4;

/** Creates a random code such as `7KQM-X3RT-...` (about 98 bits of entropy). */
export function generateRecoveryCode(): string {
  return Array.from({ length: GROUPS }, () =>
    Array.from({ length: GROUP_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join(''),
  ).join('-');
}

/** Ignores case, spaces and dashes. Returns null when the input cannot be a code. */
export function normalizeRecoveryCode(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 100) return null;
  const code = input.toUpperCase().replace(/[\s-]/g, '');
  if (code.length !== GROUPS * GROUP_LENGTH) return null;
  return [...code].every((character) => ALPHABET.includes(character)) ? code : null;
}

/** The code is random and long, so a fast hash is safe here, unlike for passwords. */
export function hashRecoveryCode(code: string): string {
  const normalized = normalizeRecoveryCode(code);
  if (!normalized) throw new Error('Invalid recovery code format.');
  return createHash('sha256').update(normalized).digest('hex');
}
