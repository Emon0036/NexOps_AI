import { promisify } from 'node:util';
import { crc32, deflateRaw } from 'node:zlib';

/**
 * A small writer for one-sheet Excel files. Excel files are used instead of CSV because every cell
 * has a type: a phone number keeps its leading zero, Bangla text needs no import step, and text
 * typed by a shopper ("=HYPERLINK(...)") is never run as a formula.
 */

const deflate = promisify(deflateRaw);
const MAX_CELL = 32_767; // Excel's own limit for one cell.
const DAY = 86_400_000;
const EXCEL_EPOCH = 25_569; // 1970-01-01 as an Excel day number.
const DHAKA_OFFSET = 6 * 3_600_000; // Reporting days use Bangladesh time (see reportRange.js).

/** Index into `cellXfs` in STYLES. */
const STYLE = { text: 0, header: 1, number: 2, money: 3, date: 4 };

// Characters XML 1.0 cannot carry, even escaped, and halves of broken surrogate pairs.
const UNSAFE =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\r': '&#13;' };
const escape = (value) =>
  String(value)
    .slice(0, MAX_CELL)
    .replace(UNSAFE, '')
    .replace(/[&<>"\r]/g, (c) => ENTITIES[c]);

/** 0 → A, 25 → Z, 26 → AA. */
function columnName(index) {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

function cell(ref, type, value) {
  if (value === null || value === undefined || value === '') return '';
  if (type === 'date') {
    const day = (value.getTime() + DHAKA_OFFSET) / DAY + EXCEL_EPOCH;
    return `<c r="${ref}" s="${STYLE.date}"><v>${day}</v></c>`;
  }
  if (type === 'number' || type === 'money') {
    if (!Number.isFinite(Number(value))) throw new TypeError(`Not a number: ${value}`);
    // Decimal strings go in as they are, so no amount passes through a float.
    return `<c r="${ref}" s="${STYLE[type]}"><v>${value}</v></c>`;
  }
  const style = type === 'header' ? ` s="${STYLE.header}"` : '';
  return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const SPREADSHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

const STYLES =
  `${XML}<styleSheet xmlns="${MAIN}">` +
  '<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd\\ hh:mm"/></numFmts>' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
  '</styleSheet>';

function sheetXml(columns, rows) {
  const last = `${columnName(columns.length - 1)}${rows.length + 1}`;
  const widths = columns
    .map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? 16}" customWidth="1"/>`)
    .join('');
  const line = (number, cells) => `<row r="${number}">${cells.join('')}</row>`;
  const names = columns.map((_, i) => columnName(i));
  const body = [
    line(
      1,
      columns.map((c, i) => cell(`${names[i]}1`, 'header', c.header)),
    ),
    ...rows.map((row, r) =>
      line(
        r + 2,
        columns.map((c, i) => cell(`${names[i]}${r + 2}`, c.type ?? 'text', row[i])),
      ),
    ),
  ];
  return (
    `${XML}<worksheet xmlns="${MAIN}"><dimension ref="A1:${last}"/>` +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    `<cols>${widths}</cols><sheetData>${body.join('')}</sheetData><autoFilter ref="A1:${last}"/></worksheet>`
  );
}

/** @param {{ name: string, data: string }[]} files */
async function zip(files) {
  const parts = [];
  const directory = [];
  let offset = 0;
  for (const { name, data } of files) {
    const raw = Buffer.from(data, 'utf8');
    const packed = await deflate(raw);
    const path = Buffer.from(name, 'utf8');
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0); // Version needed.
    shared.writeUInt16LE(0x0800, 2); // Names are UTF-8.
    shared.writeUInt16LE(8, 4); // Deflate.
    shared.writeUInt16LE(0, 6);
    shared.writeUInt16LE(0x21, 8); // 1980-01-01, the earliest date a zip can hold.
    shared.writeUInt32LE(crc32(raw), 10);
    shared.writeUInt32LE(packed.length, 14);
    shared.writeUInt32LE(raw.length, 18);
    shared.writeUInt16LE(path.length, 22);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), shared, path, packed);

    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    directory.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), shared, tail, path);
    offset += 4 + shared.length + path.length + packed.length;
  }
  const index = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, index, end]);
}

export const XLSX_TYPE = `${SPREADSHEET}.sheet`;

/**
 * @param {{
 *   sheet: string,
 *   columns: { header: string, type?: 'text' | 'number' | 'money' | 'date', width?: number }[],
 *   rows: unknown[][],
 * }} table  `date` cells take a Date and show it in Bangladesh time.
 * @returns {Promise<Buffer>}
 */
export function createXlsx({ sheet, columns, rows }) {
  // Excel refuses these characters, and names over 31 characters, in a sheet name.
  const title = escape(sheet.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31));
  return zip([
    {
      name: '[Content_Types].xml',
      data:
        `${XML}<Types xmlns="${PACKAGE}/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        `<Override PartName="/xl/workbook.xml" ContentType="${SPREADSHEET}.sheet.main+xml"/>` +
        `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${SPREADSHEET}.worksheet+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="${SPREADSHEET}.styles+xml"/></Types>`,
    },
    {
      name: '_rels/.rels',
      data: `${XML}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      name: 'xl/workbook.xml',
      data: `${XML}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="${title}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data:
        `${XML}<Relationships xmlns="${PACKAGE}/relationships">` +
        `<Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/>` +
        `<Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    },
    { name: 'xl/styles.xml', data: STYLES },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml(columns, rows) },
  ]);
}
