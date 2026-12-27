import type { APIRoute } from 'astro';
import { verifyPassword } from '@/lib/auth';
import { MAX_PASSWORD_INPUT_BYTES } from '@/lib/authApi';
import { pool } from '@/lib/db';
import { authLimiter } from '@/lib/rateLimiter';
import { generateRecoveryCode, hashRecoveryCode } from '@/lib/recoveryCode';
import { logServerError } from '@/lib/serverLogger';
import { getSessionCookie, validateSession } from '@/lib/session';

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });
}

/** Creates a new recovery code for the signed-in person, replacing any earlier one. */
export const POST: APIRoute = async ({ request }) => {
  try {
    const token = getSessionCookie(request);
    const userId = token ? await validateSession(token) : null;
    if (!userId) return json({ error: 'Unauthorized' }, 401);

    const { allowed, retryAfterSeconds } = authLimiter.checkLimit(`recovery-code:${userId}`);
    if (!allowed) {
      return json({ error: 'Too many requests, please try again later.' }, 429, {
        'Retry-After': String(retryAfterSeconds),
      });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'Request body must contain valid JSON.' }, 400);
    }
    const password = (body as { password?: unknown } | null)?.password;
    if (
      typeof password !== 'string' ||
      password.length === 0 ||
      Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_INPUT_BYTES
    ) {
      return json({ error: 'Enter your current password.' }, 400);
    }

    const result = await pool.query<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id = $1',
      [userId],
    );
    const passwordHash = result.rows[0]?.password_hash;
    if (!passwordHash || !(await verifyPassword(password, passwordHash))) {
      return json({ error: 'That password is not correct.' }, 400);
    }

    const recoveryCode = generateRecoveryCode();
    await pool.query('UPDATE users SET recovery_code_hash = $1 WHERE id = $2', [
      hashRecoveryCode(recoveryCode),
      userId,
    ]);
    return json({ recoveryCode }, 200);
  } catch (error) {
    logServerError('auth.recovery_code.failed', error);
    return json({ error: 'Internal server error' }, 500);
  }
};
