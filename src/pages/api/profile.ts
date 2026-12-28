import type { APIRoute } from 'astro';
import { isCurrency } from '../../lib/currencies';
import { pool } from '../../lib/db';
import { getTransactionUserId, jsonResponse } from '../../lib/transactionApi';
import { logServerError } from '../../lib/serverLogger';

/** Changes the currency amounts are shown in. Saved amounts are not converted. */
export const PUT: APIRoute = async ({ request }) => {
  try {
    const userId = await getTransactionUserId(request);
    if (!userId) return jsonResponse({ error: 'Unauthorized.' }, 401);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      body = null;
    }
    const { currency, ...rest } = (body ?? {}) as Record<string, unknown>;
    if (!isCurrency(currency) || Object.keys(rest).length > 0) {
      return jsonResponse({ error: 'Choose a currency from the list.' }, 400);
    }

    const result = await pool.query(
      'UPDATE profiles SET currency = $2, updated_at = CURRENT_TIMESTAMP WHERE user_id = $1',
      [userId, currency],
    );
    if (!result.rowCount) return jsonResponse({ error: 'Your profile could not be found.' }, 404);
    return jsonResponse({ currency });
  } catch (error) {
    logServerError('profile.update.failed', error);
    return jsonResponse({ error: 'Unable to change your currency.' }, 500);
  }
};
