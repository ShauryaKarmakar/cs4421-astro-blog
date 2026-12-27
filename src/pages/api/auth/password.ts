import type { APIRoute } from 'astro';
import { hashPassword, verifyPassword } from '@/lib/auth';
import { MAX_PASSWORD_INPUT_BYTES, newPasswordError } from '@/lib/authApi';
import { pool } from '@/lib/db';
import { authLimiter } from '@/lib/rateLimiter';
import { logServerError } from '@/lib/serverLogger';
import { getSessionCookie, hashSessionToken, validateSession } from '@/lib/session';

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });
}

/** Changes the signed-in person's password and signs out their other devices. */
export const POST: APIRoute = async ({ request }) => {
  try {
    const token = getSessionCookie(request);
    const userId = token ? await validateSession(token) : null;
    if (!token || !userId) return json({ error: 'Unauthorized' }, 401);

    const { allowed, retryAfterSeconds } = authLimiter.checkLimit(`password:${userId}`);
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
    const { currentPassword, newPassword } = (body ?? {}) as Record<string, unknown>;
    if (
      typeof currentPassword !== 'string' ||
      currentPassword.length === 0 ||
      Buffer.byteLength(currentPassword, 'utf8') > MAX_PASSWORD_INPUT_BYTES ||
      typeof newPassword !== 'string'
    ) {
      return json({ error: 'Enter your current password and a new one.' }, 400);
    }
    const passwordError = newPasswordError(newPassword);
    if (passwordError) return json({ error: passwordError }, 400);

    const result = await pool.query<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id = $1',
      [userId],
    );
    const currentHash = result.rows[0]?.password_hash;
    if (!currentHash || !(await verifyPassword(currentPassword, currentHash))) {
      return json({ error: 'Your current password is not correct.' }, 400);
    }
    if (newPassword === currentPassword) {
      return json({ error: 'Choose a password you are not already using.' }, 400);
    }

    // One statement, so the password and the other sessions change together.
    await pool.query(
      `WITH changed AS (
         UPDATE users SET password_hash = $1 WHERE id = $2 RETURNING id
       )
       DELETE FROM sessions USING changed
        WHERE sessions.user_id = changed.id AND sessions.token_hash <> $3`,
      [await hashPassword(newPassword), userId, await hashSessionToken(token)],
    );
    return json({ changed: true }, 200);
  } catch (error) {
    logServerError('auth.change_password.failed', error);
    return json({ error: 'Internal server error' }, 500);
  }
};
