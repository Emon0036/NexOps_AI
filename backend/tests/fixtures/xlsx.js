import { inflateRawSync } from 'node:zlib';

/** Reads a zip through its central directory: { path: text }. Enough for files createXlsx writes. */
export function unzip(file) {
  const end = file.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  const files = {};
  let at = file.readUInt32LE(end + 16);
  for (let n = file.readUInt16LE(end + 10); n > 0; n -= 1) {
    const size = file.readUInt32LE(at + 20);
    const nameLength = file.readUInt16LE(at + 28);
    const local = file.readUInt32LE(at + 42);
    const name = file.toString('utf8', at + 46, at + 46 + nameLength);
    const start = local + 30 + file.readUInt16LE(local + 26) + file.readUInt16LE(local + 28);
    files[name] = inflateRawSync(file.subarray(start, start + size)).toString('utf8');
    at += 46 + nameLength + file.readUInt16LE(at + 30) + file.readUInt16LE(at + 32);
  }
  return files;
}

const plain = (text) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#13;/g, '\r')
    .replace(/&amp;/g, '&');

/** The sheet as one object per row, keyed by the header; numbers stay text, as in the file. */
export function readSheet(file) {
  const xml = unzip(file)['xl/worksheets/sheet1.xml'];
  const rows = [...xml.matchAll(/<row r="\d+">(.*?)<\/row>/gs)].map(([, row]) =>
    Object.fromEntries(
      [...row.matchAll(/<c r="([A-Z]+)\d+"[^>]*>(?:<v>|<is><t[^>]*>)(.*?)<\/[vt]>/gs)].map(
        ([, column, value]) => [column, plain(value)],
      ),
    ),
  );
  const [header, ...body] = rows;
  return body.map((row) =>
    Object.fromEntries(Object.entries(row).map(([column, value]) => [header[column], value])),
  );
}
