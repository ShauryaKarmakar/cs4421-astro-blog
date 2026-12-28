import { isCurrency } from './currencies';
import { APP_CURRENCY } from './currencyFormatting';
import { pool } from './db';

export async function getAccountCurrency(userId: string): Promise<string> {
  const result = await pool.query<{ currency: string }>('SELECT currency FROM profiles WHERE user_id = $1', [userId]);
  const currency = result.rows[0]?.currency;
  return isCurrency(currency) ? currency : APP_CURRENCY;
}
