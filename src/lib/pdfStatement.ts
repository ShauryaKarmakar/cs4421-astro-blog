import { findColumns, parseCents, parseDate, StatementError, type Table } from './bankStatement';
import { holdingsHeading } from './portfolioStatement';

// A PDF holds words and where to print them, not rows and columns. This puts the table
// back together from the positions. Like every other file, it is read in the browser.

export interface PdfText {
  text: string;
  x: number;
  /** Measured from the bottom of the page. */
  y: number;
  width: number;
  height: number;
}

interface Cell {
  text: string;
  left: number;
  right: number;
}

const MAX_PAGES = 200;

/** Words printed at the same height, joined where only a space separates them. */
function linesOf(page: readonly PdfText[]): Cell[][] {
  const words = page.filter(({ text }) => text.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: PdfText[][] = [];
  for (const word of words) {
    const line = lines.at(-1);
    if (line && line[0].y - word.y < Math.max(line[0].height, word.height) * 0.45) line.push(word);
    else lines.push([word]);
  }
  return lines.map((line) => {
    const cells: Cell[] = [];
    for (const { text, x, width, height } of line.sort((a, b) => a.x - b.x)) {
      const last = cells.at(-1);
      const gap = last ? x - last.right : Infinity;
      if (last && gap < height * 0.8) {
        last.text += (gap > height * 0.12 ? ' ' : '') + text.trim();
        last.right = Math.max(last.right, x + width);
      } else cells.push({ text: text.trim(), left: x, right: x + width });
    }
    return cells;
  });
}

/** Headings such as "Transaction" above "Date" become one. */
function stackCells(upper: readonly Cell[], lower: readonly Cell[]): Cell[] {
  const cells = upper.map((cell) => ({ ...cell }));
  for (const { text, left, right } of lower) {
    const above = cells.find((cell) => left < cell.right && right > cell.left);
    if (above) {
      above.text += ` ${text}`;
      above.left = Math.min(above.left, left);
      above.right = Math.max(above.right, right);
    } else cells.push({ text, left, right });
  }
  return cells.sort((a, b) => a.left - b.left);
}

const FULL_DATE =
  /^(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}\.?[ -]?(?:de )?\p{L}{3,10}\.?,?[ -]?(?:de )?\d{2,4}|\p{L}{3,10}\.? \d{1,2},? \d{4})(?=\s|$)/u;
const SHORT_DATE = /^(?:\d{1,2}[/.]\d{1,2}|\d{1,2}[ -]\p{L}{3,10}|\p{L}{3,10} \d{1,2})(?=\s|$)/u;

/** The date a line starts with, and what follows it. A missing year comes from the statement. */
function leadingDate(text: string, latest: string | null): { date: string; rest: string } | null {
  const full = FULL_DATE.exec(text)?.[0];
  if (full && (parseDate(full, false) ?? parseDate(full, true))) return { date: full, rest: text.slice(full.length).trim() };
  const short = latest && SHORT_DATE.exec(text)?.[0];
  if (!short) return null;
  const withYear = (year: number) => {
    const separator = /[/.]/.exec(short)?.[0];
    return separator ? `${short}${separator}${year}` : /^\d/.test(short) ? `${short.replace('-', ' ')} ${year}` : `${short}, ${year}`;
  };
  const year = Number(latest.slice(0, 4));
  const thisYear = parseDate(withYear(year), false) ?? parseDate(withYear(year), true);
  if (!thisYear) return null;
  return { date: withYear(thisYear > latest ? year - 1 : year), rest: text.slice(short.length).trim() };
}

export function datesIn(texts: readonly string[]): string[] {
  return texts.flatMap((text) =>
    text.split(/\s+/).flatMap((_, index, words) => {
      const match = FULL_DATE.exec(words.slice(index, index + 5).join(' '))?.[0];
      return (match && parseDate(match, false)) || [];
    }),
  );
}

const latestDate = (lines: readonly Cell[][]): string | null =>
  datesIn(lines.flat().map(({ text }) => text)).sort().at(-1) ?? null;

const isMoney = (text: string): boolean => /\d/.test(text) && parseCents(text) !== null;
const isHeading = (cells: readonly Cell[]): boolean => findColumns(cells.map(({ text }) => text)) !== null;
const NOT_COMPLETED = /^(pending|reverted|declined|cancelled)\b/i;
const OTHER_ACCOUNT = /\b(?:pockets?|vaults?|savings)\b.*\b(?:from|transactions)\b/i;
const NEW_SECTION = /\btransactions?\b|\bfrom\b.*\bto\b/i;
const TOTAL =
  /^(?:sub ?-?totals?|totals?|totals? (?:payments?|money|paid|debits?|credits?|withdrawals?|deposits?|amount|in|out)\b.*)\s*:?$/i;

const ROLES = ['amount', 'debit', 'credit', 'balance'] as const;
type Role = (typeof ROLES)[number];

interface Layout {
  money: { role: Role; left: number; right: number }[];
}

/** Each line of the PDF. Lines under a list of holdings are put in that list's columns. */
export function linesFromPages(pages: readonly (readonly PdfText[])[]): Table {
  const lines = pages.flatMap((page) => linesOf(page));
  requireText(lines);
  let columns: readonly Cell[] | null = null;
  return lines.map((line) => {
    const kind = holdingsHeading(line.map(({ text }) => text));
    if (kind) columns = kind === 'holdings' ? line : null;
    if (kind || !columns) return line.map(({ text }) => text);
    const row = columns.map(() => '');
    for (const { text, left, right } of line) {
      const distances = columns.map((column) =>
        Math.min(Math.abs(column.left - left), Math.abs(column.right - right), Math.abs(column.left + column.right - left - right) / 2));
      const nearest = distances.indexOf(Math.min(...distances));
      row[nearest] = row[nearest] ? `${row[nearest]} ${text}` : text;
    }
    return row;
  });
}

function requireText(lines: readonly Cell[][]): void {
  if (lines.flat().reduce((sum, { text }) => sum + text.length, 0) >= 20) return;
  throw new StatementError(
    'This PDF is a scan or a photo, so its text cannot be read. Download the statement from your bank’s website instead.',
  );
}

export function tablesFromPages(pages: readonly (readonly PdfText[])[]): Table[] {
  const lines = pages.flatMap((page) => linesOf(page));
  requireText(lines);
  const latest = latestDate(lines);

  const table: Table = [['Date', 'Description', 'Amount', 'Debit', 'Credit', 'Balance', 'State', 'Product']];
  let layout: Layout | null = null;
  let section = ['', 'Current'];
  let date = '';
  let waiting: { text: string[]; dated: boolean } = { text: [], dated: false };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const next = lines[index + 1];
    // Headings can take two lines, unless the next line is a full set by itself.
    const headings = next && !isHeading(next) && !next.some(({ text }) => isMoney(text)) ? [line, stackCells(line, next)] : [line];
    // A heading row has no amounts in it, so the first transaction is never taken for one.
    const which = line.some(({ text }) => isMoney(text)) ? -1 : headings.findIndex(isHeading);
    if (which >= 0) {
      const cells = headings[which];
      const columns = findColumns(cells.map(({ text }) => text));
      if (columns) {
        const title = lines.slice(Math.max(0, index - 3), index).map((cellsAbove) => cellsAbove.map(({ text }) => text).join(' '))
          .findLast((text) => NEW_SECTION.test(text));
        // A page that only repeats the headings carries on the section before it.
        if (title) section = [NOT_COMPLETED.test(title) ? 'Pending' : '', OTHER_ACCOUNT.test(title) ? 'Savings' : 'Current'];
        layout = {
          money: ROLES.flatMap((role) => {
            const cell = cells[columns[role]];
            return cell ? [{ role, left: cell.left, right: cell.right }] : [];
          }),
        };
        waiting = { text: [], dated: false };
        index += which;
        continue;
      }
    }
    if (!layout) continue;

    const amounts: Partial<Record<Role, string>> = {};
    const words: string[] = [];
    const starts = leadingDate(line.map(({ text }) => text).join(' '), latest);
    let toSkip = starts ? starts.date.length : 0;
    for (const { text, left, right } of line) {
      // Numbers belong to the nearest money heading, by whichever edge lines up.
      const nearest = layout.money
        .map((column) => ({
          role: column.role,
          distance: Math.min(
            Math.abs(column.right - right), Math.abs(column.left - left),
            Math.abs(column.left + column.right - left - right) / 2,
          ),
        }))
        .sort((a, b) => a.distance - b.distance)[0];
      if (isMoney(text) && nearest.distance < 45 && !(nearest.role in amounts)) amounts[nearest.role] = text;
      else if (toSkip > 0) {
        const own = leadingDate(text, latest);
        if (own?.rest) words.push(own.rest);
        toSkip = own ? 0 : toSkip - text.length - 1;
      } else words.push(text);
    }
    if (starts) {
      date = starts.date;
      waiting = { text: [], dated: true };
    }
    const text = words.join(' ').trim();
    if (Object.keys(amounts).length === 0) {
      if (starts && words.some((word) => /\d[.,]\d{2}$/.test(word) && isMoney(word))) {
        // A payment with an amount in no known column. It is counted as unreadable, not dropped.
        table.push([date, text, '?', '?', '', '', ...section]);
        waiting = { text: [], dated: false };
      } else if (text) waiting.text.push(text);
      continue;
    }
    // A payment can start with its date on one line and finish with its amount on the next.
    // Otherwise the lines in between are small print about the payment before.
    const description = [...(waiting.dated || !text ? waiting.text : []), text].filter(Boolean).join(' ');
    waiting = { text: [], dated: false };
    if (!date || TOTAL.test(description)) continue;
    table.push([
      date, description, amounts.amount ?? '', amounts.debit ?? '', amounts.credit ?? '', amounts.balance ?? '', ...section,
    ]);
  }

  if (table.length > 1) {
    const split = table.slice(1).some((row) => row[4] || (row[3] && row[3] !== '?'));
    // Keep one kind of amount. When tables differ, signed amounts become money out or in.
    return [table.map(([day, details, amount, debit, credit, ...rest], index) => {
      if (!split) return [day, details, amount, ...rest];
      const cents = index > 0 && amount ? parseCents(amount) : null;
      if (cents === null) return [day, details, debit, credit, ...rest];
      return [day, details, ...(cents < 0n ? [amount, ''] : ['', amount]), ...rest];
    })];
  }

  const guess = unknownLayout(lines, latest);
  if (guess.length === 0) throw new StatementError('There are no transactions in this PDF that UniBudget can find.');
  return [guess];
}

/** Without known headings: every line with a date and an amount, for the person to label. */
function unknownLayout(lines: readonly Cell[][], latest: string | null): Table {
  const edges: number[] = [];
  const rows: { start: string[]; money: Map<number, string> }[] = [];
  for (const line of lines) {
    const starts = leadingDate(line.map(({ text }) => text).join(' '), latest);
    const numbers = line.filter(({ text }) => /[.,]\d{2}\b/.test(text) && isMoney(text));
    if (!starts || numbers.length === 0) continue;
    const money = new Map<number, string>();
    for (const { text, right } of numbers) {
      let edge = edges.find((known) => Math.abs(known - right) < 14);
      if (edge === undefined) edges.push((edge = right));
      money.set(edge, text);
    }
    const words = line.filter((cell) => !numbers.includes(cell)).map(({ text }) => text).join(' ');
    rows.push({ start: [starts.date, leadingDate(words, latest)?.rest ?? words], money });
  }
  edges.sort((a, b) => a - b);
  return rows.map(({ start, money }) => [...start, ...edges.map((edge) => money.get(edge) ?? '')]);
}

/** The text on each page. A password is used on this device only. */
export async function readPdf(bytes: Uint8Array, password?: string): Promise<PdfText[][]> {
  // Loaded only when someone opens a PDF, because it is large.
  const [pdf, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]);
  pdf.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdf.getDocument({ data: bytes.slice(), password, verbosity: 0 });
  try {
    const document = await task.promise;
    if (document.numPages > MAX_PAGES) {
      throw new StatementError('This PDF is too long. Download a shorter date range and try again.');
    }
    const pages: PdfText[][] = [];
    for (let number = 1; number <= document.numPages; number += 1) {
      const content = await (await document.getPage(number)).getTextContent();
      pages.push(content.items.flatMap((item) =>
        'str' in item
          ? [{ text: item.str, x: item.transform[4], y: item.transform[5], width: item.width, height: item.height || Math.abs(item.transform[3]) }]
          : [],
      ));
    }
    return pages;
  } catch (error) {
    if (error instanceof StatementError) throw error;
    if (error instanceof Error && error.name === 'PasswordException') {
      const locked = new StatementError(password ? 'That password did not open the file. Try again.' : 'This PDF has a password.');
      locked.needsPassword = true;
      throw locked;
    }
    throw new StatementError('This PDF could not be opened. Try downloading it again.');
  } finally {
    await task.destroy();
  }
}
