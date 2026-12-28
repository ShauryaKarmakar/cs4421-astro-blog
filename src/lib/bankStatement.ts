import { canonicalCategory, PRESET_CATEGORIES, type TransactionType } from './categories';
import { amountInCents } from './financialCalculations';

// Reads bank statement files in the browser. The file itself is never uploaded:
// only the rows a person chooses are sent, with the fields listed here.
export interface StatementRow {
  date: string;
  type: TransactionType;
  amount: string;
  description: string;
  /** Present only when the file already names a category UniBudget can use. */
  category?: string;
  /** Looks like money moved between the person's own accounts. */
  transfer: boolean;
}

export interface Statement {
  rows: StatementRow[];
  skipped: { notCompleted: number; otherCurrency: number; otherAccount: number; unreadable: number };
  balance: { amount: string; date: string } | null;
}

/** A problem worded for the person who chose the file. */
export class StatementError extends Error {}

const MAX_DESCRIPTION = 200;

export function decodeStatement(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

function splitCsv(text: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endCell = () => {
    row.push(cell.trim());
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  };
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character !== '"') cell += character;
      else if (text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else quoted = false;
    } else if (character === '"' && !cell.trim()) {
      cell = '';
      quoted = true;
    } else if (character === separator) endCell();
    else if (character === '\n') endRow();
    else if (character !== '\r') cell += character;
  }
  endRow();
  return rows;
}

const headingOf = (cell: string): string =>
  cell.toLowerCase().replace(/\(.*?\)|[€£$]/g, ' ').replace(/[^a-z0-9/]+/g, ' ').trim();

const DATE_HEADINGS = [
  'started date', 'transaction date', 'posted transactions date', 'booking date', 'date',
  'posting date', 'posted date', 'value date', 'completed date',
];
const TEXT_HEADING =
  /^(?:(?:transaction )?(?:description ?\d?|details)|narrative ?\d?|payee|partner name|merchant(?: name)?|name|counter ?party(?: name)?|beneficiary|store or payer)$/;

interface Columns {
  date: number;
  posted: number;
  amount: number;
  debit: number;
  credit: number;
  fee: number;
  balance: number;
  currency: number;
  state: number;
  product: number;
  kind: number;
  category: number;
  text: number[];
  own: boolean;
}

function findColumns(cells: readonly string[]): Columns | null {
  const headings = cells.map(headingOf);
  const find = (pattern: RegExp) => headings.findIndex((heading) => pattern.test(heading));
  const date = DATE_HEADINGS.map((name) => headings.indexOf(name)).find((at) => at >= 0) ?? find(/\bdate\b/);
  const debit = find(/^(?:debits?(?: amount)?|paid out|money out|withdrawals?)$/);
  const credit = find(/^(?:credits?(?: amount)?|paid in|money in|lodgements?|deposits?)$/);
  const separate = debit >= 0 && credit >= 0;
  const amount = separate ? -1 : find(/^(?:transaction )?amount\b(?! currency)/);
  if (date < 0 || (!separate && amount < 0)) return null;
  const completed = headings.indexOf('completed date');
  return {
    date,
    posted: completed >= 0 ? completed : date,
    amount,
    debit: separate ? debit : -1,
    credit: separate ? credit : -1,
    fee: headings.indexOf('fee'),
    balance: find(/^(?:running |account )?balance$/),
    currency: find(/^(?:posted |payment |account )?currency$/),
    state: find(/^(?:state|status)$/),
    product: headings.indexOf('product'),
    kind: find(/^(?:transaction )?type$|^debit\/credit$/),
    category: headings.indexOf('category'),
    text: headings.flatMap((heading, index) => (TEXT_HEADING.test(heading) ? [index] : [])),
    own: headings.includes('store or payer'),
  };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function calendarDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  const real =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real && year >= 1970 ? date.toISOString().slice(0, 10) : null;
}

const numericDate = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/;

function parseDate(value: string, monthFirst: boolean): string | null {
  const iso = /^(\d{4})[-/.](\d{2})[-/.](\d{2})(?!\d)/.exec(value);
  if (iso) return calendarDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const named = /^(\d{1,2})[ -]([a-z]{3})[a-z]*\.?,?[ -](\d{4}|\d{2})\b/i.exec(value);
  const parts = named ?? numericDate.exec(value);
  if (!parts) return null;
  const year = Number(parts[3]) + (parts[3].length === 2 ? 2000 : 0);
  if (named) return calendarDate(year, MONTHS.indexOf(named[2].toLowerCase()) + 1, Number(named[1]));
  const [day, month] = monthFirst ? [parts[2], parts[1]] : [parts[1], parts[2]];
  return calendarDate(year, Number(month), Number(day));
}

/** Signed cents, or null when the text is not clearly an amount of money. */
function parseCents(value: string): bigint | null {
  let text = value.replace(/[−–]/g, '-').replace(/EUR|[€\s\u00a0']/gi, '');
  let negative = false;
  const marker = /(DR|CR)$/i.exec(text);
  if (marker) {
    negative = marker[1].toUpperCase() === 'DR';
    text = text.slice(0, -2);
  }
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (/^-|-$/.test(text)) {
    negative = true;
    text = text.replace(/^-|-$/, '');
  }
  text = text.replace(/^\+/, '');

  // The last separator marks the decimals unless it can only be grouping thousands.
  if (/^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d{1,2})?$/.test(text)) text = text.replaceAll(',', '');
  else if (/^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d{1,2})?$/.test(text)) text = text.replaceAll('.', '').replace(',', '.');
  else text = text.replace(',', '.');
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(text)) return null;
  const cents = amountInCents(text);
  return negative ? -cents : cents;
}

function centsToAmount(cents: bigint): string {
  const absolute = cents < 0n ? -cents : cents;
  return `${cents < 0n ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}

/** Drops IBANs, card numbers and other long numbers, which UniBudget has no use for. */
function withoutAccountNumbers(text: string): string {
  return text
    .replace(/\b[A-Z]{2}\d{2}\s?[A-Z0-9]{4}(?:\s?\d{4}){2,6}(?:\s?\d{1,3})?\b/g, ' ')
    .replace(/(?:[\d*]{4}[ -]?){3,}\d{0,4}/g, ' ')
    .replace(/[\d*]{6,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function describe(cells: readonly string[], columns: Columns): string {
  const parts: string[] = [];
  for (const index of columns.text) {
    // UniBudget's own download puts ' before text a spreadsheet would run as a formula.
    const text = (cells[index] ?? '').replace(/^'(?=[=+\-@])/, '');
    if (text && !parts.includes(text)) parts.push(text);
  }
  return withoutAccountNumbers(parts.join(' ')).slice(0, MAX_DESCRIPTION).trim();
}

const TRANSFER = /\b(?:to|from) (?:\w+ )?(?:pocket|vault|savings)\b|\bpocket withdrawal\b|\bown account\b|^exchanged to\b/i;
const EUR_ONLY = 'UniBudget works in euros, and this file is in another currency.';

export function readStatement(source: string): Statement {
  const text = source.replace(/^\uFEFF/, '');
  if (!text.trim()) throw new StatementError('This file is empty.');
  if (text.startsWith('%PDF')) {
    throw new StatementError('This is a PDF. Please download the statement as a CSV file instead.');
  }
  if (text.startsWith('PK\u0003\u0004') || text.startsWith('\u00d0\u00cf')) {
    throw new StatementError('This is an Excel workbook. Open it, choose Save As, and pick CSV.');
  }

  let lines: string[][] = [];
  let columns: Columns | null = null;
  for (const separator of [',', ';', '\t']) {
    const candidate = splitCsv(text, separator);
    // Some banks put the account name and dates above the headings.
    for (let index = 0; index < Math.min(candidate.length, 25) && !columns; index += 1) {
      columns = findColumns(candidate[index]);
      if (columns) lines = candidate.slice(index);
    }
    if (columns) break;
  }
  if (!columns) {
    throw new StatementError('This file needs a heading row with a date and an amount. Is it a CSV from your bank?');
  }
  const found = columns;
  const [headings, ...body] = lines;
  if (body.length === 0) throw new StatementError('This file has no transactions in it.');
  const moneyHeadings = [found.amount, found.debit, found.credit].map((index) => headings[index] ?? '').join(' ');
  if (/£|\$|\b(?:GBP|USD|CHF|PLN|SEK|DKK|NOK|CAD|AUD|INR)\b/i.test(moneyHeadings)) {
    throw new StatementError(EUR_ONLY);
  }

  // Day first, unless a date such as 12/25/2026 is only possible with the month first.
  const numeric = body.flatMap((cells) => numericDate.exec(cells[found.date] ?? '') ?? []);
  const monthFirst =
    numeric.some((_, index) => index % 4 === 2 && Number(numeric[index]) > 12) &&
    !numeric.some((_, index) => index % 4 === 1 && Number(numeric[index]) > 12);

  const skipped = { notCompleted: 0, otherCurrency: 0, otherAccount: 0, unreadable: 0 };
  const rows: StatementRow[] = [];
  const balances: { at: string; date: string; cents: bigint; change: bigint }[] = [];

  for (const cells of body) {
    const at = (index: number) => (index >= 0 ? (cells[index] ?? '') : '');
    if (/pend|revert|declin|fail|cancel/i.test(at(found.state))) {
      skipped.notCompleted += 1;
      continue;
    }
    if (at(found.currency) && at(found.currency).toUpperCase() !== 'EUR') {
      skipped.otherCurrency += 1;
      continue;
    }
    if (at(found.product) && !/^current$/i.test(at(found.product))) {
      skipped.otherAccount += 1;
      continue;
    }

    const date = parseDate(at(found.date), monthFirst);
    let cents: bigint | null;
    if (found.amount >= 0) {
      cents = parseCents(at(found.amount));
      if (cents !== null && cents > 0n && /^(?:debit|dr)$/i.test(at(found.kind))) cents = -cents;
      const fee = at(found.fee) ? parseCents(at(found.fee)) : 0n;
      if (cents !== null && fee !== null) cents -= fee;
    } else {
      const absolute = (value: string) => {
        const parsed = value ? parseCents(value) : 0n;
        return parsed !== null && parsed < 0n ? -parsed : parsed;
      };
      const out = absolute(at(found.debit));
      const into = absolute(at(found.credit));
      cents = out === null || into === null ? null : into - out;
    }
    if (!date || cents === null) {
      skipped.unreadable += 1;
      continue;
    }

    const balance = at(found.balance) ? parseCents(at(found.balance)) : null;
    if (balance !== null) {
      const posted = at(found.posted);
      const day = parseDate(posted, monthFirst) ?? date;
      const time = /[ T](\d{2}:\d{2}(?::\d{2})?)/.exec(posted)?.[1] ?? '';
      balances.push({ at: day + time, date: day, cents: balance, change: cents });
    }
    if (cents === 0n) continue; // For example an opening balance line.

    const type: TransactionType = cents < 0n ? 'expense' : 'income';
    const written = at(found.category);
    const known = canonicalCategory(written, PRESET_CATEGORIES[type]);
    const category = written && (found.own || PRESET_CATEGORIES[type].includes(known)) ? known : undefined;
    const description = describe(cells, found);
    rows.push({
      date,
      type,
      amount: centsToAmount(cents < 0n ? -cents : cents),
      description,
      transfer: /^exchange$/i.test(at(found.kind)) || TRANSFER.test(description),
      ...(category ? { category } : {}),
    });
  }

  if (rows.length === 0) {
    if (skipped.otherCurrency > 0) throw new StatementError(EUR_ONLY);
    throw new StatementError('There are no transactions in this file that UniBudget can read.');
  }
  return { rows, skipped, balance: latestBalance(balances) };
}

function latestBalance(
  lines: readonly { at: string; date: string; cents: bigint; change: bigint }[],
): Statement['balance'] {
  if (lines.length === 0) return null;
  const first = lines[0];
  const last = lines[lines.length - 1];
  // Banks list either the oldest or the newest line first. If every line has the same
  // date, the running balance shows which way round it is.
  const newestFirst =
    first.at !== last.at
      ? first.at > last.at
      : lines.length > 1 && lines[1].cents + first.change === first.cents;
  const ordered = newestFirst ? [...lines].reverse() : lines;
  const latest = ordered.reduce((best, line) => (line.at >= best.at ? line : best));
  return { amount: centsToAmount(latest.cents), date: latest.date };
}

const RULES: Record<TransactionType, readonly (readonly [string, RegExp])[]> = {
  income: [
    ['Refund', /\b(?:refund(?:ed)?|reversal|cashback)\b/i],
    ['Job', /\b(?:salary|payroll|wages?|payslip)\b/i],
    ['Student loan', /\bstudent (?:loan|finance)\b/i],
    ['Scholarship', /\b(?:susi|scholarship|bursary|grant)\b/i],
  ],
  expense: [
    ['Eating out', /\b(?:deliveroo|just ?eat|uber ?\*? ?eats|mc ?donald'?s|supermac'?s|burger king|kfc|subway|domino'?s|starbucks|costa|insomnia|nando'?s|caf[eé]|coffee|restaurant|pizza|bakery|takeaway|pub|bar)(?![\p{L}\p{N}])/iu],
    ['Groceries', /\b(?:tesco|aldi|lidl|dunnes|super ?valu|centra|spar|mace|londis|sainsbury'?s|asda|morrisons|waitrose|co-?op|iceland|carrefour|groceries|supermarket)\b/i],
    ['Transport', /\b(?:bus|irish rail|iarnr[oó]d|luas|dart|leap ?card|tfi|trainline|uber|bolt|free ?now|taxi|parking|circle k|applegreen|petrol)\b/i],
    ['Subscriptions', /\b(?:netflix|spotify|disney ?plus|prime video|amazon prime|apple\.com\/bill|icloud|google one|youtube premium|audible|openai|chatgpt|patreon|subscription)\b/i],
    ['Travel', /\b(?:ryanair|aer lingus|easyjet|airbnb|booking\.com|hostelworld|hotel|hostel|airlines?)\b/i],
    ['Rent', /\b(?:rent|landlord|letting)\b/i],
    ['Bills', /\b(?:electric ireland|bord g[aá]is|energia|sse airtricity|airtricity|vodafone|three|eir|virgin media|sky|gomo|48 months|insurance|broadband|electricity)(?![\p{L}\p{N}])/iu],
    ['Health', /\b(?:pharmacy|boots|chemist|doctor|dental|dentist|clinic|hospital|gym)\b/i],
    ['Clothing', /\b(?:penneys|primark|zara|h&m|asos|shein|vinted|jd sports|tk ?maxx)\b/i],
    ['Study', /\b(?:university|college|tuition|udemy|coursera|eason|bookshop|books|stationery)\b/i],
    ['Entertainment', /\b(?:cinema|odeon|omniplex|steam|playstation|nintendo|xbox|ticketmaster|eventbrite)\b/i],
  ],
};

interface PastTransaction {
  type: TransactionType;
  category: string;
  description: string;
  storeName: string | null;
}

// Shop lines often end in a changing branch or terminal number.
export const shopKey = (text: string): string =>
  text.toLowerCase().replace(/[^\p{L}]+/gu, ' ').trim();

/** The person's latest choice for the same shop, then well-known names, then Other. */
export function suggestCategory(
  row: Pick<StatementRow, 'type' | 'description' | 'category'>,
  past: readonly PastTransaction[],
): string {
  if (row.category) return row.category;
  const key = shopKey(row.description);
  const before =
    key &&
    past.find(
      (item) => item.type === row.type && (shopKey(item.description) === key || shopKey(item.storeName ?? '') === key),
    );
  if (before) return before.category;
  return RULES[row.type].find(([, pattern]) => pattern.test(row.description))?.[0] ?? 'Other';
}

/**
 * Marks lines that are probably saved already. Each saved transaction accounts for one
 * line, so buying the same coffee twice in a day is not treated as a repeat.
 */
export function findDuplicates(
  rows: readonly Pick<StatementRow, 'date' | 'type' | 'amount' | 'description'>[],
  saved: readonly { transactionDate: string; type: TransactionType; amount: string; description: string }[],
): boolean[] {
  const waiting = new Map<string, string[]>();
  for (const item of saved) {
    const key = `${item.transactionDate} ${item.type} ${amountInCents(item.amount)}`;
    waiting.set(key, [...(waiting.get(key) ?? []), item.description]);
  }
  const keys = rows.map((row) => `${row.date} ${row.type} ${amountInCents(row.amount)}`);
  const marks = rows.map((row, index) => {
    const descriptions = waiting.get(keys[index]);
    const at = descriptions?.indexOf(row.description) ?? -1;
    if (at >= 0) descriptions?.splice(at, 1);
    return at >= 0;
  });
  return marks.map((mark, index) => mark || waiting.get(keys[index])?.pop() !== undefined);
}
