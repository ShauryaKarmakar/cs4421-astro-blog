import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readStatementFile } from '../src/lib/statementFile';
import { readTables } from '../src/lib/bankStatement';

function zip(files: Record<string, string>): Uint8Array {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(Buffer.byteLength(text), 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(Buffer.byteLength(text), 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    parts.push(local, Buffer.from(name), data);
    directory.push(central, Buffer.from(name));
    offset += 30 + name.length + data.length;
  }
  const size = directory.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, ...directory, end]));
}

const bytes = (text: string) => new TextEncoder().encode(text);

describe('readStatementFile', () => {
  it('reads an Excel workbook, including its dates, gaps and shared text', async () => {
    const file = zip({
      'xl/workbook.xml': '<workbook/>',
      'xl/styles.xml':
        '<styleSheet><numFmts><numFmt numFmtId="170" formatCode="dd/mm/yyyy"/><numFmt numFmtId="171" formatCode="[Red]0.00"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="170"/><xf numFmtId="171"/></cellXfs></styleSheet>',
      'xl/sharedStrings.xml':
        '<sst><si><t>Date</t></si><si><t>Description</t></si><si><t>Amount</t></si><si><r><t>Fish </t></r><r><t>&amp; Chips</t></r></si></sst>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="s"><v>2</v></c></row>' +
        '<row r="2" spans="1:4"/><row r="3"><c r="A3" s="1" t="n"><v>46380</v></c><c r="B2" t="s"><v>3</v></c><c r="C2"/><c r="D2" s="2"><v>-23.450000000000003</v></c></row></sheetData></worksheet>',
    });
    const tables = await readStatementFile(file);
    expect(readTables(tables).rows[0]).toMatchObject({
      date: '2026-12-24', type: 'expense', amount: '23.45', description: 'Fish & Chips',
    });
  });

  it('reads an OFX file with its currency and balance', async () => {
    const tables = await readStatementFile(bytes(
      'OFXHEADER:100\n<OFX><CURDEF>EUR<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261224120000[-3:BRT]<TRNAMT>-12.50<FITID>1<NAME>Padaria &amp; Co</STMTTRN>' +
      '<STMTTRN><DTPOSTED>20261225<TRNAMT>5.00<MEMO>Pix</STMTTRN><LEDGERBAL><BALAMT>99.10<DTASOF>20261226</LEDGERBAL></OFX>',
    ));
    const result = readTables(tables);
    expect(result.rows.map((row) => [row.date, row.amount, row.description])).toEqual([
      ['2026-12-24', '12.50', 'Padaria & Co'],
      ['2026-12-25', '5.00', 'Pix'],
    ]);
    expect(result.balance).toEqual({ amount: '99.10', date: '2026-12-26' });
  });

  it('reads the web page tables some banks call .xls', async () => {
    const tables = await readStatementFile(bytes(
      '<html><table><tr><th>Date</th><th>Description</th><th>Amount</th></tr><tr><td>24/12/2026</td><td><b>Caf&#233;</b></td><td>-1.00</td></tr></table></html>',
    ));
    expect(readTables(tables).rows[0].description).toBe('Café');
  });

  it('still reads CSV', async () => {
    expect(readTables(await readStatementFile(bytes('Date;Description;Amount\n24/12/2026;A;-1'))).rows).toHaveLength(1);
  });

  it.each([
    [new Uint8Array(), /empty/],
    [bytes('%PDF-1.7'), /PDF/],
    [new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]), /older Excel/],
    [new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]), /could not be opened/],
    [zip({ 'xl/worksheets/sheet1.xml': ' '.repeat(31_000_000) }), /too large/],
  ])('explains a file it cannot open', async (file, message) => {
    await expect(readStatementFile(file)).rejects.toThrow(message);
  });
});
