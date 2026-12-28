import type { APIRoute } from 'astro';
import { pool } from '../../../lib/db';
import { parseInvestmentInput, type Investment } from '../../../lib/investments';
import { logServerError } from '../../../lib/serverLogger';
import { getTransactionUserId, jsonResponse } from '../../../lib/transactionApi';

export const GET: APIRoute = async ({ request }) => {
  try {
    const userId = await getTransactionUserId(request);
    if (!userId) return jsonResponse({ error: 'Unauthorized.' }, 401);
    const result = await pool.query<Investment>(
      `SELECT i.id, i.name, i.type,
              json_agg(json_build_object(
                'date', v.value_date::text, 'invested', v.invested::text, 'value', v.value::text
              ) ORDER BY v.value_date) AS history
       FROM investments i
       JOIN investment_values v ON v.investment_id = i.id
       WHERE i.user_id = $1
       GROUP BY i.id
       ORDER BY lower(i.name), i.created_at`,
      [userId],
    );
    return jsonResponse({ investments: result.rows });
  } catch (error) {
    logServerError('investments.list.failed', error);
    return jsonResponse({ error: 'Unable to load your investments.' }, 500);
  }
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const userId = await getTransactionUserId(request);
    if (!userId) return jsonResponse({ error: 'Unauthorized.' }, 401);
    const input = parseInvestmentInput(await request.json().catch(() => null));
    if (!input.valid) return jsonResponse({ error: input.error }, 400);

    const { name, type, date, invested, value } = input.value;
    const result = await pool.query<{ id: string }>(
      `WITH added AS (
         INSERT INTO investments (user_id, name, type) VALUES ($1, $2, $3) RETURNING id
       )
       INSERT INTO investment_values (investment_id, value_date, invested, value)
       SELECT id, $4::date, $5::numeric, $6::numeric FROM added
       RETURNING investment_id AS id`,
      [userId, name, type, date, invested, value],
    );
    return jsonResponse({ id: result.rows[0].id }, 201);
  } catch (error) {
    logServerError('investments.create.failed', error);
    return jsonResponse({ error: 'Unable to save this investment.' }, 500);
  }
};
