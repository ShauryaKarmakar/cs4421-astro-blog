import type { APIRoute } from 'astro';
import { hashPassword } from '@/lib/auth';
import { MAX_EMAIL_INPUT_CHARS, newPasswordError } from '@/lib/authApi';
import { pool } from '@/lib/db';
import { authLimiter, getClientIP } from '@/lib/rateLimiter';
import {
  generateRecoveryCode,
  hashRecoveryCode,
  normalizeRecoveryCode,
} from '@/lib/recoveryCode';
import { logServerError } from '@/lib/serverLogger';

// The same message covers an unknown email, a wrong code and an account without
// a code, so the response never reveals whether an account exists.
const INVALID_DETAILS = 'That email and recovery code do not match.';

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });
}

/** Sets a new password with a recovery code, then signs out every device. */
export const POST: APIRoute = async ({ request }) => {
  const { allowed, retryAfterSeconds } = authLimiter.checkLimit(`reset:${getClientIP(request)}`);
  if (!allowed) {
    return json({ error: 'Too many requests, please try again later.' }, 429, {
      'Retry-After': String(retryAfterSeconds),
    });
  }

  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'Request body must contain valid JSON.' }, 400);
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return json({ error: 'Request body must be a JSON object.' }, 400);
    }

    const { email, recoveryCode, password } = body as Record<string, unknown>;
    if (
      typeof email !== 'string' ||
      email.trim().length === 0 ||
      email.length > MAX_EMAIL_INPUT_CHARS ||
      typeof password !== 'string'
    ) {
      return json({ error: 'Email, recovery code and new password are required.' }, 400);
    }
    const passwordError = newPasswordError(password);
    if (passwordError) return json({ error: passwordError }, 400);

    const code = normalizeRecoveryCode(recoveryCode);
    if (!code) return json({ error: INVALID_DETAILS }, 400);
    const codeHash = hashRecoveryCode(code);

    const match = await pool.query<{ id: string }>(
      'SELECT id FROM users WHERE email = $1 AND recovery_code_hash = $2',
      [email.toLowerCase().trim(), codeHash],
    );
    const userId = match.rows[0]?.id;
    if (!userId) return json({ error: INVALID_DETAILS }, 400);

    // Hash before opening a transaction so a connection is not held meanwhile.
    const passwordHash = await hashPassword(password);
    const nextCode = generateRecoveryCode();

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Matching the old code again makes it single use under concurrent requests.
      const updated = await client.query(
        `UPDATE users
            SET password_hash = $1, recovery_code_hash = $2
          WHERE id = $3 AND recovery_code_hash = $4`,
        [passwordHash, hashRecoveryCode(nextCode), userId, codeHash],
      );
      if (updated.rowCount !== 1) {
        await client.query('ROLLBACK');
        return json({ error: INVALID_DETAILS }, 400);
      }
      await client.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
      await client.query('COMMIT');
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        logServerError('auth.reset_password.rollback.failed', rollbackError);
      }
      throw error;
    } finally {
      client.release();
    }

    return json({ recoveryCode: nextCode }, 200);
  } catch (error) {
    logServerError('auth.reset_password.failed', error);
    return json({ error: 'Internal server error' }, 500);
  }
};
