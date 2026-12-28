import type { APIRoute } from 'astro';
import { pool } from '../../../lib/db';
import { parseInvestmentInput } from '../../../lib/investments';
import { logServerError } from '../../../lib/serverLogger';
import { getTransactionUserId, isValidDate, isValidTransactionId, jsonResponse } from '../../../lib/transactionApi';

const notFound = () => jsonResponse({ error: 'This investment could not be found.' }, 404);

/** Saves the name and type, and the value for one day. The same day again replaces it. */
export const PUT: APIRoute = async ({ request, params }) => {
  try {
    const userId = await getTransactionUserId(request);
    if (!userId) return jsonResponse({ error: 'Unauthorized.' }, 401);
    if (!isValidTransactionId(params.id)) return jsonResponse({ error: 'Invalid investment ID.' }, 400);
    const input = parseInvestmentInput(await request.json().catch(() => null));
    if (!input.valid) return jsonResponse({ error: input.error }, 400);

    const { name, type, date, invested, value } = input.value;
    const result = await pool.query(
      `WITH changed AS (
         UPDATE investments SET name = $3, type = $4, updated_at = CURRENT_TIMESTAMP
         WHERE user_id = $1 AND id = $2 RETURNING id
       )
       INSERT INTO investment_values (investment_id, value_date, invested, value)
       SELECT id, $5::date, $6::numeric, $7::numeric FROM changed
       ON CONFLICT (investment_id, value_date)
         DO UPDATE SET invested = EXCLUDED.invested, value = EXCLUDED.value
       RETURNING investment_id`,
      [userId, params.id, name, type, date, invested, value],
    );
    return result.rows.length ? jsonResponse({ id: params.id }) : notFound();
  } catch (error) {
    logServerError('investments.update.failed', error);
    return jsonResponse({ error: 'Unable to save this investment.' }, 500);
  }
};

/** Deletes the investment or, with ?date=, one past value of it. The last value always stays. */
export const DELETE: APIRoute = async ({ request, params }) => {
  try {
    const userId = await getTransactionUserId(request);
    if (!userId) return jsonResponse({ error: 'Unauthorized.' }, 401);
    if (!isValidTransactionId(params.id)) return jsonResponse({ error: 'Invalid investment ID.' }, 400);
    const date = new URL(request.url).searchParams.get('date');
    if (date !== null && !isValidDate(date)) return jsonResponse({ error: 'Enter a valid date.' }, 400);

    const result = date === null
      ? await pool.query('DELETE FROM investments WHERE user_id = $1 AND id = $2 RETURNING id', [userId, params.id])
      : await pool.query(
          `DELETE FROM investment_values v USING investments i
           WHERE i.user_id = $1 AND i.id = $2 AND v.investment_id = i.id AND v.value_date = $3::date
             AND EXISTS (SELECT 1 FROM investment_values other
                         WHERE other.investment_id = i.id AND other.value_date <> v.value_date)
           RETURNING v.investment_id`,
          [userId, params.id, date],
        );
    return result.rows.length ? jsonResponse({ deleted: true }) : notFound();
  } catch (error) {
    logServerError('investments.delete.failed', error);
    return jsonResponse({ error: 'Unable to delete this.' }, 500);
  }
};
