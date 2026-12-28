export interface CsvTransaction {
  type: 'income' | 'expense';
  amount: string;
  category: string;
  description: string;
  transactionDate: string;
  storeName: string | null;
}

function cell(value: string): string {
  // Spreadsheets run text that starts with these characters as a formula.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Builds a spreadsheet file. Expenses are negative so a column total is the balance. */
export function transactionsToCsv(transactions: readonly CsvTransaction[], currency = 'EUR'): string {
  const rows = transactions.map((transaction) => [
    transaction.transactionDate,
    transaction.type === 'income' ? 'Income' : 'Expense',
    cell(transaction.category),
    cell(transaction.description),
    cell(transaction.storeName ?? ''),
    `${transaction.type === 'expense' ? '-' : ''}${transaction.amount}`,
  ]);
  const header = ['Date', 'Type', 'Category', 'Description', 'Store or payer', `Amount (${currency})`];
  // The byte order mark makes Excel read accents and currency signs correctly.
  return `\uFEFF${[header, ...rows].map((row) => row.join(',')).join('\r\n')}\r\n`;
}
