import type { APIRoute } from 'astro';
import { pool } from '../../../lib/db';
import {
  getTransactionUserId,
  isValidTransactionId,
  jsonResponse,
  parseTransactionInput,
  type TransactionInput,
} from '../../../lib/transactionApi';
import { logServerError } from '../../../lib/serverLogger';

const MAX_ROWS = 500;

/** Reads the one list this route accepts, or null when the body is not usable. */
async function readList(request: Request, field: string): Promise<unknown[] | null> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return null;
  }
  const list = (body as Record<string, unknown> | null)?.[field];
  return Array.isArray(list) && list.length > 0 && list.length <= MAX_ROWS ? list : null;
}

/** Saves up to 500 transactions together: either all of them or none. */
export const POST: APIRoute = async ({ request }) => {
  try {
    const userId = await getTransactionUserId(request);
    if (!userId) return jsonResponse({ error: 'Unauthorized.' }, 401);

    const list = await readList(request, 'transactions');
    if (!list) return jsonResponse({ error: `Send between 1 and ${MAX_ROWS} transactions.` }, 400);

    const rows: TransactionInput[] = [];
    for (const [index, item] of list.entries()) {
      const validation = parseTransactionInput(item);
      if (!validation.valid) {
        return jsonResponse({ error: `Transaction ${index + 1}: ${validation.error}` }, 400);
      }
      rows.push(validation.value as TransactionInput);
    }

    const result = await pool.query<{ id: string }>(
      `INSERT INTO transactions (user_id, type, amount, category, description, transaction_date)
       SELECT $1, type, amount, category, description, transaction_date
       FROM unnest($2::text[], $3::numeric[], $4::text[], $5::text[], $6::date[])
         AS item(type, amount, category, description, transaction_date)
       RETURNING id`,
      [
        userId,
        rows.map((row) => row.type),
        rows.map((row) => row.amount),
        rows.map((row) => row.category),
        rows.map((row) => row.description ?? ''),
        rows.map((row) => row.transactionDate),
      ],
    );
    return jsonResponse({ ids: result.rows.map((row) => row.id) }, 201);
  } catch (error) {
    logServerError('transactions.import.failed', error);
    return jsonResponse({ error: 'Unable to import transactions.' }, 500);
  }
};

/** Undoes an import by removing the transactions it added. */
export const DELETE: APIRoute = async ({ request }) => {
  try {
    const userId = await getTransactionUserId(request);
    if (!userId) return jsonResponse({ error: 'Unauthorized.' }, 401);

    const ids = await readList(request, 'ids');
    if (!ids || !ids.every((id) => typeof id === 'string' && isValidTransactionId(id))) {
      return jsonResponse({ error: `Send between 1 and ${MAX_ROWS} transaction IDs.` }, 400);
    }

    const result = await pool.query(
      'DELETE FROM transactions WHERE user_id = $1 AND id = ANY($2::uuid[])',
      [userId, ids],
    );
    return jsonResponse({ deleted: result.rowCount ?? 0 });
  } catch (error) {
    logServerError('transactions.import_undo.failed', error);
    return jsonResponse({ error: 'Unable to undo the import.' }, 500);
  }
};
