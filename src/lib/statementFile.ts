import { splitTables, StatementError, type Table } from './bankStatement';

// Turns the file types banks offer into plain tables. This runs in the browser.
const MAX_UNPACKED = 30_000_000;

function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}
export { decodeText as decodeStatement };

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const unescapeText = (text: string): string =>
  text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (whole, hex, decimal, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

/** Some banks put a few stray bytes before the PDF mark. */
export const isPdf = (bytes: Uint8Array): boolean =>
  new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('%PDF-');

export async function readStatementFile(
  bytes: Uint8Array,
  password?: string,
  kind: 'bank' | 'investments' = 'bank',
): Promise<Table[]> {
  if (bytes.length === 0) throw new StatementError('This file is empty.');
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return readWorkbook(bytes);
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) {
    throw new StatementError('This is an older Excel file (.xls). Open it, choose Save As, and pick .xlsx or CSV.');
  }
  if (isPdf(bytes)) {
    const { linesFromPages, readPdf, tablesFromPages } = await import('./pdfStatement');
    const pages = await readPdf(bytes, password);
    return kind === 'bank' ? tablesFromPages(pages) : [linesFromPages(pages)];
  }
  const text = decodeText(bytes);
  if (/<OFX>/i.test(text)) return [readOfx(text)];
  if (/^\s*<[\s\S]*<table/i.test(text)) return readWebTables(text);
  return splitTables(text);
}

/** Excel files are zip archives of XML. Only the parts that hold cells are unpacked. */
async function unzip(bytes: Uint8Array, wanted: RegExp): Promise<Map<string, string>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('No zip directory.');

  const files = new Map<string, string>();
  let unpacked = 0;
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left -= 1) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('Bad zip entry.');
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const local = view.getUint32(at + 42, true);
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (!wanted.test(name)) continue;

    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const packed = new Uint8Array(bytes.subarray(start, start + size));
    const source = new Blob([packed]).stream();
    const reader = (method === 0 ? source : source.pipeThrough(new DecompressionStream('deflate-raw'))).getReader();
    const decoder = new TextDecoder();
    let text = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      unpacked += value.length;
      if (unpacked > MAX_UNPACKED) {
        await reader.cancel();
        throw new StatementError('This file is too large. Download a shorter date range and try again.');
      }
      text += decoder.decode(value, { stream: true });
    }
    files.set(name, text + decoder.decode());
  }
  return files;
}

const attribute = (tag: string, name: string): string | undefined =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const textOf = (xml: string): string =>
  unescapeText([...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)</g)].map((match) => match[1]).join(''));

/** Which cell styles show a number as a date. */
function dateStyles(styles: string): boolean[] {
  const custom = new Map<string, boolean>();
  for (const [tag] of styles.matchAll(/<(?:\w+:)?numFmt\s[^>]*>/g)) {
    const code = (attribute(tag, 'formatCode') ?? '').replace(/\[[^\]]*\]|&quot;.*?&quot;|\\./g, '');
    custom.set(attribute(tag, 'numFmtId') ?? '', /[dy]/i.test(code));
  }
  const cells = /<(?:\w+:)?cellXfs[\s\S]*?<\/(?:\w+:)?cellXfs>/.exec(styles)?.[0] ?? '';
  return [...cells.matchAll(/<(?:\w+:)?xf\s[^>]*>/g)].map(([tag]) => {
    const format = attribute(tag, 'numFmtId') ?? '0';
    return custom.get(format) ?? /^(?:1[4-7]|22|2[7-9]|3[016]|5[0-8])$/.test(format);
  });
}

async function readWorkbook(bytes: Uint8Array): Promise<Table[]> {
  let files: Map<string, string>;
  try {
    files = await unzip(bytes, /^xl\/(?:workbook|styles|sharedStrings|worksheets\/[^/]+)\.xml$/i);
  } catch (error) {
    if (error instanceof StatementError) throw error;
    throw new StatementError('This Excel file could not be opened. Try downloading it again, or choose CSV.');
  }
  const shared = [...(files.get('xl/sharedStrings.xml') ?? '').matchAll(/<(?:\w+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?si>/g)]
    .map((match) => textOf(match[1]));
  const dates = dateStyles(files.get('xl/styles.xml') ?? '');
  const from1904 = /date1904="(?:1|true)"/.test(files.get('xl/workbook.xml') ?? '');

  const cellText = (tag: string, content: string): string => {
    const type = attribute(tag, 't');
    if (type === 'inlineStr') return textOf(content);
    const value = unescapeText(/<(?:\w+:)?v(?:\s[^>]*)?>([^<]*)</.exec(content)?.[1] ?? '');
    if (type === 's') return shared[Number(value)] ?? '';
    if ((type && type !== 'n') || value === '' || !Number.isFinite(Number(value))) return value;
    if (dates[Number(attribute(tag, 's') ?? -1)]) {
      const days = Number(value) + (from1904 ? 1462 : 0);
      const time = new Date(Math.round(days * 86_400) * 1000 + Date.UTC(1899, 11, 30));
      return Number.isNaN(time.getTime()) ? '' : time.toISOString().slice(0, 19).replace('T', ' ');
    }
    // Excel can store 23.45 as 23.450000000000003.
    return String(Number(Number(value).toFixed(4)));
  };

  return [...files]
    .filter(([name]) => name.startsWith('xl/worksheets/'))
    .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
    .map(([, sheet]) =>
      [...sheet.matchAll(/<(?:\w+:)?row(?:\s[^>]*[^/>])?>([\s\S]*?)<\/(?:\w+:)?row>/g)].map(([, row]) => {
        const cells: string[] = [];
        for (const [, tag, content = ''] of row.matchAll(/<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
          const letters = /^[A-Z]{1,3}/.exec(attribute(tag ?? '', 'r') ?? '')?.[0];
          const column = letters
            ? [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1
            : cells.length;
          while (cells.length < column) cells.push('');
          cells[column] = cellText(tag ?? '', content).trim();
        }
        return cells;
      }).filter((cells) => cells.some(Boolean)),
    );
}

/** OFX and QFX: a format made for money apps, offered by many banks. */
function readOfx(text: string): Table {
  const field = (block: string, name: string): string =>
    unescapeText(new RegExp(`<${name}>([^<\\r\\n]*)`, 'i').exec(block)?.[1] ?? '').trim();
  const currency = field(text, 'CURDEF');
  const table: Table = [['Date', 'Description', 'Amount', 'Currency', 'Balance']];
  for (const block of text.split(/<STMTTRN>/i).slice(1)) {
    const item = block.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0];
    table.push([
      field(item, 'DTPOSTED').slice(0, 8), field(item, 'NAME') || field(item, 'MEMO'), field(item, 'TRNAMT'), currency, '',
    ]);
  }
  const ledger = text.split(/<LEDGERBAL>/i)[1];
  if (ledger) table.push([field(ledger, 'DTASOF').slice(0, 8), '', '0', currency, field(ledger, 'BALAMT')]);
  return table;
}

function readWebTables(text: string): Table[] {
  return [...text.matchAll(/<table[\s\S]*?<\/table>/gi)].map(([table]) =>
    [...table.matchAll(/<tr[\s\S]*?(?=<tr|<\/table)/gi)].map(([row]) =>
      [...row.matchAll(/<t[dh](?:\s[^>]*)?>([\s\S]*?)(?=<\/?t[dhr]\b|<\/table|$)/gi)].map(([, cell]) =>
        unescapeText(cell.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim(),
      ),
    ).filter((cells) => cells.some(Boolean)),
  );
}
