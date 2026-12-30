import type { APIRoute } from 'astro';
import { pool } from '../../../lib/db';
import { parseInvestmentInput } from '../../../lib/investments';
import { logServerError } from '../../../lib/serverLogger';
import { getTransactionUserId, jsonResponse } from '../../../lib/transactionApi';

const MAX_INVESTMENTS = 200;

/** Saves the values from one statement. Investments already saved under the same name are updated. */
export const POST: APIRoute = async ({ request }) => {
  try {
    const userId = await getTransactionUserId(request);
    if (!userId) return jsonResponse({ error: 'Unauthorized.' }, 401);

    const body = (await request.json().catch(() => null)) as { date?: unknown; investments?: unknown } | null;
    const items = body?.investments;
    if (!Array.isArray(items) || items.length === 0 || items.length > MAX_INVESTMENTS) {
      return jsonResponse({ error: `Send between 1 and ${MAX_INVESTMENTS} investments.` }, 400);
    }
    const rows: { name: string; type: string; invested: string; value: string }[] = [];
    let date = '';
    for (const item of items) {
      const input = parseInvestmentInput(typeof item === 'object' && item !== null ? { ...item, date: body?.date } : item);
      if (!input.valid) return jsonResponse({ error: input.error }, 400);
      const { name, type, invested, value } = input.value;
      if (rows.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
        return jsonResponse({ error: `“${name}” is in the list twice.` }, 400);
      }
      date = input.value.date;
      rows.push({ name, type, invested, value });
    }

    const result = await pool.query(
      `WITH input AS (
         SELECT * FROM jsonb_to_recordset($3::jsonb) AS x(name text, type text, invested numeric, value numeric)
       ), known AS (
         SELECT DISTINCT ON (lower(i.name)) i.id, lower(i.name) AS key
         FROM investments i JOIN input ON lower(input.name) = lower(i.name)
         WHERE i.user_id = $1
         ORDER BY lower(i.name), i.created_at
       ), added AS (
         INSERT INTO investments (user_id, name, type)
         SELECT $1, name, type FROM input WHERE lower(name) NOT IN (SELECT key FROM known)
         RETURNING id, lower(name) AS key
       )
       INSERT INTO investment_values (investment_id, value_date, invested, value)
       SELECT target.id, $2::date, input.invested, input.value
       FROM (SELECT * FROM known UNION ALL SELECT * FROM added) target
       JOIN input ON lower(input.name) = target.key
       ON CONFLICT (investment_id, value_date)
         DO UPDATE SET invested = EXCLUDED.invested, value = EXCLUDED.value
       RETURNING investment_id`,
      [userId, date, JSON.stringify(rows)],
    );
    return jsonResponse({ saved: result.rows.length });
  } catch (error) {
    logServerError('investments.import.failed', error);
    return jsonResponse({ error: 'Unable to save these investments.' }, 500);
  }
};
