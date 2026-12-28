import { headingOf, parseCents, StatementError, type Table } from './bankStatement';
import { otherCurrency } from './currencies';
import { datesIn } from './pdfStatement';

// Finds the list of what a person owns in a broker's or pension's statement.
export interface Holding {
  name: string;
  type: string;
  currency: string;
  valueCents: bigint;
  /** What was paid. Null when the statement does not say. */
  investedCents: bigint | null;
}

const NAME = /^(?:company(?: name)?|(?:fund|scheme|security|product|asset|stock|investment|instrument) name|name|description|product|security|securities|fund|scheme|instrument|investments?|holdings?|asset|bezeichnung|wertpapier|titel|produit|libelle|producto|valor|omschrijving)$/u;
const SYMBOL = /^(?:symbol|ticker|symbol\/isin|isin|coin|token)$/;
const VALUE = /^(?:(?:current|market|total|closing|position|holding|local|latest|fund)? ?value(?: (?:now|today))?(?: in [a-z]{3})?|(?:current |market )?valuation(?: in [a-z]{3})?|kurswert.*|marktwert.*|valorisation|valor de mercado|marktwaarde|waarde)$/u;
const COST = /^(?:(?:total |adjusted )?cost(?: basis| value)?|book (?:cost|value)|(?:amount |total |value )?invested(?: amount| value)?|purchase (?:value|cost|amount)|amount paid|(?:total )?paid in|(?:total )?contributions?|einstandswert|kaufwert)$/;
const UNIT_COST = /^(?:(?:average|avg|purchase|buy|unit|cost)(?: (?:cost|buy|purchase|share|unit))? ?(?:price|cost|rate)?(?: paid)?|price paid|einstandskurs|kaufkurs)$/;
const GAIN = /^(?:(?:unreali[sz]ed|total|open|net)? ?(?:(?:capital )?gains?(?:[ /]+loss(?:es)?)?|p ?[/l]? ?l|profit(?:[ /]+loss)?|result|return))$/;
const QUANTITY = /^(?:quantity|qty|(?:no of |number of )?(?:shares|units)|(?:closing |unit )?balance units|closing units|amount|stuck|stk|anzahl|cantidad|aantal)$/;
const TRADE = /^(?:(?:trade |settlement |transaction )?date(?: and time)?|time|side|action|order type)$/;
const TOTAL = /^(?:sub ?-?|grand )?totals?\b|^(?:available |uninvested )?cash(?: (?:balance|value|total))?$/i;

interface Columns {
  names: number[];
  value: number;
  cost: number;
  unitCost: number;
  gain: number;
  quantity: number;
  currency: number;
}

/** Whether a line is the top of a list of holdings, or of another table that ends one. */
export function holdingsHeading(cells: readonly string[]): 'holdings' | 'other' | null {
  const headings = cells.map(headingOf);
  if (headings.filter(Boolean).length < 2 || cells.some((cell) => cell && toCents(cell) !== null)) return null;
  if (headings.some((heading) => TRADE.test(heading))) return 'other';
  const named = headings.some((heading) => NAME.test(heading) || SYMBOL.test(heading));
  return named && headings.some((heading) => VALUE.test(heading)) ? 'holdings' : null;
}

function findColumns(cells: readonly string[], currency: string): Columns {
  // Percentages sit beside the amounts and often share their names.
  const headings = cells.map((cell) => (cell.includes('%') ? '' : headingOf(cell)));
  const find = (pattern: RegExp) => {
    const matches = headings.flatMap((heading, index) => (pattern.test(heading) ? [index] : []));
    return matches.find((index) => cells[index].includes(currency)) ?? matches[0] ?? -1;
  };
  return {
    names: [find(NAME), find(SYMBOL)].filter((index) => index >= 0),
    value: find(VALUE),
    cost: find(COST),
    unitCost: find(UNIT_COST),
    gain: find(GAIN),
    quantity: find(QUANTITY),
    currency: find(/^(?:currency|ccy|wahrung|devise|moneda|valuta)$/),
  };
}

/** Numbers with any count of decimals: brokers write 0.12345678 shares and 1,234.5678. */
function parseNumber(text: string): number | null {
  const negative = /^\(.*\)$/.test(text.trim()) || /[-−–]/.test(text);
  let digits = text.replace(/[^\d.,]/g, '').replace(/^[.,]+|[.,]+$/g, '');
  if (!digits || (text.match(/\p{L}/gu)?.length ?? 0) > 6) return null;
  const last = Math.max(digits.lastIndexOf(','), digits.lastIndexOf('.'));
  if (last >= 0) {
    const grouping = digits[last] === ',' && /^[1-9]\d{0,2}(?:,\d{3})+$/.test(digits);
    digits = grouping
      ? digits.replaceAll(',', '')
      : `${digits.slice(0, last).replace(/[.,]/g, '')}.${digits.slice(last + 1)}`;
  }
  const value = Number(digits);
  return Number.isFinite(value) ? (negative ? -value : value) : null;
}

function toCents(text: string): bigint | null {
  const exact = parseCents(text);
  if (exact !== null) return exact;
  if (!/^[-−(]?\s*(?:[\p{L}\p{Sc}]{1,4}\s*)?[-−]?[\d.,'’\s]+\)?(?:\s*[\p{L}\p{Sc}]{1,4})?$/u.test(text)) return null;
  const value = parseNumber(text);
  return value === null || Math.abs(value) > 9_999_999_999 ? null : BigInt(Math.round(value * 100));
}

function guessType(name: string): string {
  if (/\b(?:etfs?|etcs?|ucits|funds?|index|fonds|sicav)\b/i.test(name)) return 'Funds and ETFs';
  if (/\b(?:bitcoin|ethereum|ether|btc|eth|solana|cardano|dogecoin|xrp|litecoin|crypto)\b/i.test(name)) return 'Crypto';
  if (/\b(?:pension|retirement|prsa)\b/i.test(name)) return 'Pension';
  if (/\b(?:bonds?|treasury|gilts?|anleihe)\b/i.test(name)) return 'Bonds';
  return 'Shares';
}

export function readHoldings(
  tables: readonly Table[],
  currency: string,
  today: string,
): { holdings: Holding[]; date: string | null } {
  let best: { holdings: Holding[]; date: string | null } = { holdings: [], date: null };
  for (const table of tables) {
    const found = readTable(table, currency, today);
    if (found.holdings.length > best.holdings.length) best = found;
  }
  if (best.holdings.length === 0) {
    throw new StatementError(
      'UniBudget cannot find a list of what you own in this file. It needs the name and value of each investment. ' +
      'Look for a portfolio, holdings or valuation statement, not a list of trades.',
    );
  }
  return best;
}

function readTable(table: Table, currency: string, today: string): { holdings: Holding[]; date: string | null } {
  const holdings = new Map<string, Holding>();
  const seen = new Set<string>();
  const otherText: string[] = [];
  let columns: Columns | null = null;
  let headings: readonly string[] = [];
  let sectionCurrency = currency;
  let rowsInTable = new Map<string, number>();

  for (const cells of table) {
    const kind = holdingsHeading(cells);
    if (kind) {
      columns = kind === 'holdings' ? findColumns(cells, currency) : null;
      headings = cells;
      rowsInTable = new Map();
      continue;
    }
    const filled = cells.filter((cell) => cell.trim());
    const value = columns ? toCents(cells[columns.value] ?? '') : null;
    const name = columns?.names.map((index) => (cells[index] ?? '').trim()).find(Boolean) ?? '';
    if (!columns || value === null || !name) {
      otherText.push(...filled);
      // A title such as "USD Portfolio breakdown", or "USD" on a line by itself.
      const title = filled.join(' ');
      const named = filled.length === 1 && /^(?:[A-Z]{3}$|[A-Z]{3} )/.test(title) ? otherCurrency(title.slice(0, 3), currency) : null;
      if (named) sectionCurrency = named;
      else if (title === currency || title.startsWith(`${currency} `)) sectionCurrency = currency;
      continue;
    }
    if (filled.slice(0, 3).some((cell) => TOTAL.test(cell.trim())) || value < 0n) continue;

    // The same table can appear twice, but one table can also list two equal purchases.
    const line = filled.join('|');
    const times = (rowsInTable.get(line) ?? 0) + 1;
    rowsInTable.set(line, times);
    if (seen.has(`${times}|${line}`)) continue;
    seen.add(`${times}|${line}`);

    const { cost, gain, unitCost, quantity } = columns;
    const at = (index: number) => (index >= 0 ? (cells[index] ?? '') : '');
    let invested = toCents(at(cost));
    const gained = toCents(at(gain));
    if (invested === null && gained !== null) invested = value - gained;
    const units = parseNumber(at(quantity));
    const each = parseNumber(at(unitCost));
    if (invested === null && units !== null && each !== null) invested = BigInt(Math.round(units * each * 100));
    if (invested !== null && invested < 0n) invested = null;

    const written = at(columns.currency).trim();
    const heading = headings[columns.value];
    const holdingCurrency = /^[A-Z]{3}$/.test(written) && !heading.includes(currency)
      ? written
      : heading.includes(currency) ? currency : (otherCurrency(at(columns.value), currency) ?? otherCurrency(heading, currency) ??
        (/\p{Sc}|[A-Z]{3}/u.test(at(columns.value)) ? currency : sectionCurrency));

    const key = `${name.toLowerCase()}|${holdingCurrency}`;
    const known = holdings.get(key);
    if (known) {
      known.valueCents += value;
      known.investedCents = known.investedCents === null || invested === null ? null : known.investedCents + invested;
    } else {
      holdings.set(key, {
        name: name.slice(0, 100), type: guessType(name), currency: holdingCurrency, valueCents: value, investedCents: invested,
      });
    }
  }
  const date = datesIn(otherText).filter((day) => day <= today).sort().at(-1) ?? null;
  return { holdings: [...holdings.values()], date };
}

/** Null when the rate is not a usable number. */
export function convertCents(cents: bigint, rate: string): bigint | null {
  const value = Number(rate);
  if (!rate.trim() || !Number.isFinite(value) || value <= 0) return null;
  return BigInt(Math.round(Number(cents) * value));
}
