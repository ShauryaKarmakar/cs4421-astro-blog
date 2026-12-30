import { canonicalCategory, PRESET_CATEGORIES, type TransactionType } from './categories';
import { otherCurrency } from './currencies';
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

export type Table = string[][];

/** Which column holds what. -1 means there is none. */
export interface ColumnChoice {
  date: number;
  description: number;
  amount: number;
  debit: number;
  credit: number;
  balance: number;
}

export interface ReadOptions {
  currency?: string;
  /** Set when the person points at the columns themselves. */
  columns?: ColumnChoice;
  monthFirst?: boolean;
}

export interface Statement {
  rows: StatementRow[];
  skipped: { notCompleted: number; otherCurrency: number; otherAccount: number; unreadable: number };
  balance: { amount: string; date: string } | null;
  table: Table;
  columns: ColumnChoice;
  monthFirst: boolean;
  /** Every date works both as day/month and as month/day. */
  dateOrderUnsure: boolean;
  /** How often the amounts do not add up to the next printed balance. Null without balances. */
  balanceGaps: number | null;
}

/** A problem worded for the person who chose the file. */
export class StatementError extends Error {
  /** The currency the file is in, when that is the problem. */
  currency?: string;
  /** Set when the file is locked. */
  needsPassword?: boolean;
  /** The file's contents, when the person could point at the columns. */
  table?: Table;
}

const MAX_DESCRIPTION = 200;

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

/** Reads text with each separator banks use. The right one is recognised later. */
export function splitTables(source: string): Table[] {
  const text = source.replace(/^\uFEFF/, '').replace(/^sep=.\r?\n/i, '');
  if (!text.trim()) throw new StatementError('This file is empty.');
  return [',', ';', '\t', '|'].map((separator) => splitCsv(text, separator));
}

const plain = (text: string): string =>
  text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
export const headingOf = (cell: string): string =>
  plain(cell).replace(/\(.*?\)|[*:]\w*/g, ' ').replace(/[^\p{L}\p{N}/]+/gu, ' ').trim();

const DATE_HEADINGS = [
  'started date', 'transaction date', 'posted transactions date', 'booking date', 'buchungstag', 'date',
  'posting date', 'posted date', 'value date', 'completed date',
];
// Statements in other languages: German, French, Spanish, Portuguese, Italian, Dutch,
// Polish, Nordic, Czech, Hungarian, Turkish, Russian, Chinese and Japanese.
const DATE_WORD =
  /(?:^|\s)(?:\p{L}*date|datum|\p{L}+datum|buchungstag|data|fecha|dato|tarih|pvm|paivays|keltezes|дата|dt)(?:\s|$)|日期|日付|取引日|날짜/u;
const TEXT_HEADING = new RegExp(
  '^(?:(?:transaction )?(?:description ?\\d?|details|remarks)|narration|narrative ?\\d?|particulars|title|payee|partner name|' +
  'merchant(?: name)?|name|counter ?party(?: name)?|beneficiary|store or payer|' +
  'buchungstext|beschreibung|.*(?:empfanger|beguenstigter|zahlungspflichtiger).*|libelle.*|intitule|nature de l operation|' +
  'concepto|descripcion|detalle|descricao|historico|lancamento|descrizione|causale|omschrijving|naam(?: .*)?|' +
  'opis(?: .*)?|tytul|nadawca.*|beskrivning|tekst|text|forklaring|selite|saaja.*|popis|nazev.*|kozlemeny|' +
  'aciklama|описание|назначение.*|摘要|摘要内容|お取り扱い内容|内容|交易描述|交易说明|적요)$', 'u');
const AMOUNT_HEADING =
  /^(?:(?:transaction )?amount\b(?! currency).*|betrag|umsatz|montant|importe|monto|valor|importo|bedrag|kwota(?: operacji)?|belopp|belob|beløb|maara|castka|osszeg|tutar|quantia|сумма|金额|金額|交易金额|금액)$/u;
const DEBIT_HEADING =
  /^(?:debits?(?: am(?:oun)?t)?|paid out|money out|payments? out|payments? made|withdrawals?(?: am(?:oun)?t)?|spent|soll|ausgaben?|debito|cargos?|dare|uscite|af|obciazenia|ut(?: fra konto)?|borc|расход|支出(?:金额)?|お支払金額|お引出し|출금)$/u;
const CREDIT_HEADING =
  /^(?:credits?(?: am(?:oun)?t)?|paid in|money in|payments? in|payments? received|lodgements?|deposits?(?: am(?:oun)?t)?|received|haben|einnahmen?|credito|abonos?|avere|entrate|bij|uznania|inn?(?: pa konto)?|alacak|приход|收入(?:金额)?|お預り金額|お預入れ|입금)$/u;
const BALANCE_HEADING =
  /^(?:(?:running|account|closing|available|ledger)? ?bal(?:ance)?|saldos?(?: .*)?|solde|kontostand|zostatek|zustatek|egyenleg|bakiye|остаток|余额|账户余额|残高|差引残高|잔액)$/u;

interface Columns extends ColumnChoice {
  posted: number;
  fee: number;
  currency: number;
  state: number;
  product: number;
  kind: number[];
  category: number;
  text: number[];
  own: boolean;
}

export function findColumns(cells: readonly string[]): Columns | null {
  const headings = cells.map(headingOf);
  const find = (pattern: RegExp) => headings.findIndex((heading) => pattern.test(heading));
  const date = DATE_HEADINGS.map((name) => headings.indexOf(name)).find((at) => at >= 0) ?? find(DATE_WORD);
  const debit = find(DEBIT_HEADING);
  const credit = find(CREDIT_HEADING);
  const separate = debit >= 0 && credit >= 0;
  const amount = separate ? -1 : find(AMOUNT_HEADING);
  if (date < 0 || (!separate && amount < 0)) return null;
  const completed = headings.indexOf('completed date');
  const text = headings.flatMap((heading, index) => (TEXT_HEADING.test(heading) ? [index] : []));
  return {
    date,
    posted: completed >= 0 ? completed : date,
    amount,
    debit: separate ? debit : -1,
    credit: separate ? credit : -1,
    fee: headings.indexOf('fee'),
    balance: find(BALANCE_HEADING),
    currency: find(/^(?:(?:posted |payment |account )?currency|wa?ehrung|wahrung|devise|moneda|moeda|divisa|valuta|waluta|muntsoort|mena|币种|통화)$/u),
    state: find(/^(?:state|status)$/),
    product: headings.indexOf('product'),
    kind: headings.flatMap((heading, index) =>
      /^(?:(?:transaction )?type|details|debit\/credit|dr\/cr|af bij|soll\/haben)$/.test(heading) ? [index] : []),
    category: headings.indexOf('category'),
    text,
    description: text[0] ?? -1,
    own: headings.includes('store or payer'),
  };
}

const MONTHS = new Map<string, number>();
for (const language of ['en', 'de', 'fr', 'es', 'pt', 'it', 'nl', 'pl', 'sv', 'da', 'nb', 'fi', 'cs', 'tr']) {
  for (const style of ['long', 'short'] as const) {
    const format = new Intl.DateTimeFormat(language, { day: 'numeric', month: style, timeZone: 'UTC' });
    for (let month = 0; month < 12; month += 1) {
      const part = format.formatToParts(new Date(Date.UTC(2026, month, 1))).find(({ type }) => type === 'month');
      const name = plain(part?.value ?? '').replace(/\.$/, '');
      if (/^\p{L}+$/u.test(name) && !MONTHS.has(name)) MONTHS.set(name, month + 1);
    }
  }
}

function calendarDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  const real =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real && year >= 1970 ? date.toISOString().slice(0, 10) : null;
}

const numericDate = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/;

export function parseDate(value: string, monthFirst: boolean): string | null {
  const yearFirst = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(value) ?? /^((?:19|20)\d{2})(\d{2})(\d{2})(?!\d)/.exec(value);
  if (yearFirst) return calendarDate(Number(yearFirst[1]), Number(yearFirst[2]), Number(yearFirst[3]));
  const fullYear = (year: string) => Number(year) + (year.length === 2 ? 2000 : 0);

  const numeric = numericDate.exec(value);
  if (numeric) {
    const [, first, second, year] = numeric;
    return monthFirst
      ? calendarDate(fullYear(year), Number(first), Number(second))
      : calendarDate(fullYear(year), Number(second), Number(first));
  }
  const text = plain(value);
  const monthOf = (name: string) => MONTHS.get(name) ?? MONTHS.get(name.slice(0, 3)) ?? 0;
  const dayName = /^(\d{1,2})\.?[ -]?(?:de )?(\p{L}{3,})\.?,?[ -]?(?:de )?(\d{4}|\d{2})(?!\d)/u.exec(text);
  if (dayName) return calendarDate(fullYear(dayName[3]), monthOf(dayName[2]), Number(dayName[1]));
  const nameDay = /^(\p{L}{3,})\.? (\d{1,2}),? (\d{4})/u.exec(text);
  return nameDay ? calendarDate(Number(nameDay[3]), monthOf(nameDay[1]), Number(nameDay[2])) : null;
}

/** Signed cents, or null when the text is not clearly an amount of money. */
export function parseCents(value: string): bigint | null {
  let text = value.replace(/[−–]/g, '-').replace(/[\s\u00a0\u202f'’]/g, '');
  let negative = false;
  const marker = /\d\.?(DR|CR)$/i.exec(text);
  if (marker) {
    negative = marker[1].toUpperCase() === 'DR';
    text = text.slice(0, -2);
  }
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  // A currency can stand before or after the number: €5, -R$5, Rs.5, 5 zł.
  const sign = '(?:[\\p{L}\\p{Sc}]{1,4}\\.?|\\p{L}{0,3}\\p{Sc})';
  const parts = new RegExp(`^([-+]?)${sign}?([-+]?)(\\d[\\d.,]*)([-+]?)${sign}?$`, 'u').exec(text);
  if (!parts) return null;
  if ([parts[1], parts[2], parts[4]].includes('-')) negative = true;
  text = parts[3];

  // The last separator marks the decimals unless it can only be grouping thousands.
  // Indian grouping has pairs before the last three digits: 1,23,456.
  if (/^[1-9]\d{0,2}(?:,\d{2,3})*,\d{3}(?:\.\d{1,2})?$/.test(text)) text = text.replaceAll(',', '');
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
    if (text && !/^(?:debit|credit)$/i.test(text) && !parts.includes(text)) parts.push(text);
  }
  return withoutAccountNumbers(parts.join(' ')).slice(0, MAX_DESCRIPTION).trim();
}

const TRANSFER = /\b(?:to|from) (?:\w+ )?(?:pocket|vault|savings)\b|\bpocket withdrawal\b|\bown account\b|^exchanged to\b/i;

function wrongCurrency(found: string, expected: string): StatementError {
  const error = new StatementError(`This file is in ${found}, but your UniBudget account is in ${expected}.`);
  error.currency = found;
  return error;
}

export const readStatement = (source: string, options: ReadOptions = {}): Statement =>
  readTables(splitTables(source), options);

export function readTables(tables: readonly Table[], options: ReadOptions = {}): Statement {
  const { currency = 'EUR' } = options;
  let lines: Table = [];
  let columns: Columns | null = null;
  for (const table of tables) {
    // Some banks put the account name and dates above the headings.
    for (let index = 0; index < Math.min(table.length, 25) && !columns; index += 1) {
      columns = findColumns(table[index]);
      if (columns) lines = table.slice(index);
    }
    if (columns) break;
  }
  if (!columns) lines = widestTable(tables);
  if (options.columns) {
    const { description, date } = options.columns;
    const none = { fee: -1, currency: -1, state: -1, product: -1, kind: [], category: -1, own: false };
    columns = {
      ...(columns ?? none),
      ...options.columns,
      posted: columns?.date === date ? columns.posted : date,
      text: columns?.description === description ? columns.text : [description],
    };
  }
  if (!columns) {
    const error = new StatementError('UniBudget does not recognise this file’s columns.');
    if (lines.length > 0 && lines[0].length > 1) error.table = lines;
    else error.message += ' It needs a date and an amount. Is it a statement from your bank?';
    throw error;
  }
  const found = columns;
  const hasHeadings = parseDate(lines[0][found.date] ?? '', false) === null && parseDate(lines[0][found.date] ?? '', true) === null;
  const body = hasHeadings ? lines.slice(1) : lines;
  if (body.length === 0) throw new StatementError('This file has no transactions in it.');

  const money = [found.amount, found.debit, found.credit].filter((index) => index >= 0);
  for (const cells of lines.slice(0, 6)) {
    const other = otherCurrency(money.map((index) => cells[index] ?? '').join(' '), currency);
    if (other) throw wrongCurrency(other, currency);
  }

  // Dates such as 05/06/2026 are settled by another date in the file, or else by the currency.
  const numeric = body.flatMap((cells) => {
    const parts = numericDate.exec(cells[found.date] ?? '');
    return parts ? [[Number(parts[1]), Number(parts[2])]] : [];
  });
  const dayFirstOnly = numeric.some(([first]) => first > 12);
  const monthFirstOnly = numeric.some(([, second]) => second > 12);
  const monthFirst = options.monthFirst ?? (monthFirstOnly !== dayFirstOnly ? monthFirstOnly : currency === 'USD');
  const dateOrderUnsure =
    !dayFirstOnly && !monthFirstOnly && numeric.some(([first, second]) => first !== second);

  const skipped = { notCompleted: 0, otherCurrency: 0, otherAccount: 0, unreadable: 0 };
  const rows: StatementRow[] = [];
  let foreign: string | undefined;
  const running: { change: bigint; balance: bigint | null }[] = [];
  const balances: { at: string; date: string; cents: bigint; change: bigint }[] = [];

  for (const cells of body) {
    const at = (index: number) => (index >= 0 ? (cells[index] ?? '') : '');
    if (/pend|revert|declin|fail|cancel/i.test(at(found.state))) {
      skipped.notCompleted += 1;
      continue;
    }
    const rowCurrency = at(found.currency).toUpperCase();
    if (/^[A-Z]{3}$/.test(rowCurrency) && rowCurrency !== currency) {
      skipped.otherCurrency += 1;
      foreign ??= rowCurrency;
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
      if (cents !== null && cents > 0n && found.kind.some((index) => /^(?:debit|dr|soll|af)$/i.test(at(index)))) cents = -cents;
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
      // Titles and headings above the first transaction are not missing transactions.
      if (rows.length > 0 || date || cents !== null) skipped.unreadable += 1;
      continue;
    }

    const balance = at(found.balance) ? parseCents(at(found.balance)) : null;
    running.push({ change: cents, balance });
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
      transfer: found.kind.some((index) => /^exchange$/i.test(at(index))) || TRANSFER.test(description),
      ...(category ? { category } : {}),
    });
  }

  if (rows.length === 0) {
    if (foreign) throw wrongCurrency(foreign, currency);
    const error = new StatementError('UniBudget could not read any transactions with these columns.');
    error.table = lines;
    throw error;
  }
  const { date, description, amount, debit, credit, balance } = found;
  return {
    rows,
    skipped,
    balance: latestBalance(balances),
    table: lines,
    columns: { date, description, amount, debit, credit, balance },
    monthFirst,
    dateOrderUnsure,
    balanceGaps: countBalanceGaps(running),
  };
}

function countBalanceGaps(lines: readonly { change: bigint; balance: bigint | null }[]): number | null {
  if (lines.filter(({ balance }) => balance !== null).length < 2) return null;
  const count = (ordered: typeof lines) => {
    let expected: bigint | null = null;
    let gaps = 0;
    for (const { change, balance } of ordered) {
      if (expected !== null) expected += change;
      if (balance === null) continue;
      if (expected !== null && expected !== balance) gaps += 1;
      expected = balance;
    }
    return gaps;
  };
  // Statements run either way: oldest first or newest first.
  return Math.min(count(lines), count([...lines].reverse()));
}

/** The reading of the file that looks most like a table, for a person to check. */
function widestTable(tables: readonly Table[]): Table {
  let best: Table = [];
  let bestScore = 0;
  for (const table of tables) {
    const widths = new Map<number, number>();
    for (const { length } of table) widths.set(length, (widths.get(length) ?? 0) + 1);
    const [width, count] = [...widths].sort((a, b) => b[1] * b[0] - a[1] * a[0])[0] ?? [0, 0];
    if (width < 2 || width * count <= bestScore) continue;
    bestScore = width * count;
    best = table.filter((cells) => cells.length === width);
  }
  return best;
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
    ['Refund', /\b(?:refund(?:ed)?|reembolso|remboursement|ruckerstattung|reversal|cashback)\b/i],
    ['Job', /\b(?:salary|payroll|wages?|payslip|gehalt|lohn|salaire|salario|nomina|stipendio)\b/i],
    ['Student loan', /\bstudent (?:loan|finance)\b/i],
    ['Scholarship', /\b(?:susi|scholarship|bursary|grant)\b/i],
  ],
  expense: [
    ['Eating out', /\b(?:deliveroo|just ?eat|uber ?\*? ?eats|mc ?donald'?s|supermac'?s|burger king|kfc|subway|domino'?s|starbucks|costa|insomnia|nando'?s|caf[eé]|coffee|restaurant|pizza|bakery|takeaway|swiggy|zomato|ifood|doordash|grubhub|glovo|foodora|chipotle|greggs|padaria|lanchonete|lieferando|pub|bar)(?![\p{L}\p{N}])/iu],
    ['Groceries', /\b(?:tesco|aldi|lidl|dunnes|super ?valu|centra|spar|mace|londis|sainsbury'?s|asda|morrisons|waitrose|co-?op|iceland|carrefour|groceries|supermarket|walmart|kroger|costco|trader joe'?s|whole foods|safeway|rewe|edeka|kaufland|mercadona|albert heijn|jumbo|biedronka|woolworths|coles|dmart|bigbasket|blinkit|zepto|mercado|supermercado|supermarche|supermarkt)\b/i],
    ['Transport', /\b(?:bus|irish rail|iarnr[oó]d|luas|dart|leap ?card|tfi|trainline|uber|bolt|free ?now|taxi|parking|circle k|lyft|ola|sncf|deutsche bahn|renfe|tfl|metro|irctc|rapido|applegreen|petrol)\b/i],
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
  text.replace(/^(?:POSC?\d{2}[A-Z]{3}|VD[PC]-)\s*/, '').toLowerCase().replace(/[^\p{L}]+/gu, ' ').trim();

/** The person's latest choice for the same shop, then well-known names. */
export function findCategory(
  row: Pick<StatementRow, 'type' | 'description' | 'category'>,
  past: readonly PastTransaction[],
): string | undefined {
  if (row.category) return row.category;
  const key = shopKey(row.description);
  const before =
    key &&
    past.find(
      (item) => item.type === row.type && (shopKey(item.description) === key || shopKey(item.storeName ?? '') === key),
    );
  if (before) return before.category;
  return RULES[row.type].find(([, pattern]) => pattern.test(row.description))?.[0];
}

export const suggestCategory = (...input: Parameters<typeof findCategory>): string => findCategory(...input) ?? 'Other';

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
