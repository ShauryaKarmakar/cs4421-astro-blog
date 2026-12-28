import type { APIRoute } from 'astro';
import { pool } from '../../lib/db';
import { getTransactionUserId, isValidDate, jsonResponse } from '../../lib/transactionApi';
import { logServerError } from '../../lib/serverLogger';

const amountPattern = /^-?(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/;

interface BalanceRow {
  amount: string | null;
  date: string | null;
}

export const GET: APIRoute = async ({ request }) => {
  try {
    const userId = await getTransactionUserId(request);
    if (!userId) return jsonResponse({ error: 'Unauthorized.' }, 401);
    const result = await pool.query<BalanceRow>(
      `SELECT bank_balance::text AS amount, bank_balance_date::text AS date
       FROM users WHERE id = $1`,
      [userId],
    );
    const row = result.rows[0];
    return jsonResponse({ balance: row?.amount && row.date ? row : null });
  } catch (error) {
    logServerError('balance.get.failed', error);
    return jsonResponse({ error: 'Unable to retrieve your bank balance.' }, 500);
  }
};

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
    const { amount, date, ...rest } = (body ?? {}) as Record<string, unknown>;
    if (
      typeof amount !== 'string' ||
      !amountPattern.test(amount) ||
      typeof date !== 'string' ||
      !isValidDate(date) ||
      Object.keys(rest).length > 0
    ) {
      return jsonResponse({ error: 'Enter an amount with up to two decimal places, and a valid date.' }, 400);
    }

    await pool.query(
      `UPDATE users SET bank_balance = $2, bank_balance_date = $3 WHERE id = $1`,
      [userId, amount, date],
    );
    return jsonResponse({ balance: { amount, date } });
  } catch (error) {
    logServerError('balance.save.failed', error);
    return jsonResponse({ error: 'Unable to save your bank balance.' }, 500);
  }
};

export const DELETE: APIRoute = async ({ request }) => {
  try {
    const userId = await getTransactionUserId(request);
    if (!userId) return jsonResponse({ error: 'Unauthorized.' }, 401);
    await pool.query(
      'UPDATE users SET bank_balance = NULL, bank_balance_date = NULL WHERE id = $1',
      [userId],
    );
    return jsonResponse({ balance: null });
  } catch (error) {
    logServerError('balance.remove.failed', error);
    return jsonResponse({ error: 'Unable to remove your bank balance.' }, 500);
  }
};
