import { AppError } from '../../shared/errors.js';

/**
 * Byte-level image validation for uploads. The file's own signature decides its type (never the
 * file name or a client claim alone), so SVG, HTML and polyglot uploads are refused. Dimensions
 * come from the image headers. Metadata that can carry personal data (EXIF/GPS, XMP, IPTC,
 * comments, text chunks) is removed; pixel data is kept byte-for-byte, so no re-encoding
 * library is needed.
 */

export const IMAGE_TYPES = Object.freeze({
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
});

/** Upper bounds that keep decoding cheap for browsers (decompression-bomb guard). */
export const MAX_IMAGE_SIDE = 6000;
export const MAX_IMAGE_PIXELS = 36_000_000;

const invalid = (message = 'The file is not a valid JPEG, PNG or WebP image.') =>
  new AppError(422, 'INVALID_IMAGE', message);

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Returns the MIME type indicated by the file signature, or null. */
export function sniffImageType(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buf.length >= 8 && buf.subarray(0, 8).equals(PNG_SIGNATURE)) return 'image/png';
  if (
    buf.length >= 12 &&
    buf.toString('latin1', 0, 4) === 'RIFF' &&
    buf.toString('latin1', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

// JPEG markers that carry metadata rather than image data: APP1 (EXIF, XMP), APP13 (IPTC) and
// COM (comments). APP0 (JFIF), APP2 (ICC colour profile) and APP14 (Adobe) are kept.
const JPEG_DROP = new Set([0xe1, 0xed, 0xfe]);
const JPEG_SOF = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

function inspectJpeg(buf) {
  const parts = [buf.subarray(0, 2)];
  let offset = 2;
  let size = null;
  while (offset < buf.length) {
    if (buf[offset] !== 0xff) throw invalid();
    let markerAt = offset + 1;
    while (markerAt < buf.length && buf[markerAt] === 0xff) markerAt += 1; // fill bytes
    if (markerAt >= buf.length) throw invalid();
    const marker = buf[markerAt];
    if (marker === 0xd9) throw invalid(); // EOI before any scan data
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) throw invalid();
    if (markerAt + 3 > buf.length) throw invalid();
    const length = buf.readUInt16BE(markerAt + 1);
    const end = markerAt + 1 + length;
    if (length < 2 || end > buf.length) throw invalid();
    if (JPEG_SOF.has(marker)) {
      if (length < 7) throw invalid();
      size = { height: buf.readUInt16BE(markerAt + 4), width: buf.readUInt16BE(markerAt + 6) };
    }
    if (marker === 0xda) {
      // Start of scan: the rest is entropy-coded data up to EOI, kept as is.
      if (!size) throw invalid();
      parts.push(buf.subarray(markerAt - 1));
      return { ...size, data: Buffer.concat(parts) };
    }
    if (!JPEG_DROP.has(marker)) parts.push(buf.subarray(markerAt - 1, end));
    offset = end;
  }
  throw invalid();
}

// PNG chunks kept: the critical ones plus colour and transparency information. Everything else
// (tEXt, zTXt, iTXt, eXIf, tIME, animation chunks...) is dropped; an APNG becomes its first frame.
const PNG_KEEP = new Set([
  'IHDR',
  'PLTE',
  'IDAT',
  'IEND',
  'tRNS',
  'gAMA',
  'cHRM',
  'sRGB',
  'iCCP',
  'sBIT',
  'bKGD',
  'pHYs',
]);

function inspectPng(buf) {
  const parts = [PNG_SIGNATURE];
  let offset = 8;
  let size = null;
  let sawData = false;
  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('latin1', offset + 4, offset + 8);
    const end = offset + 12 + length;
    if (end > buf.length) throw invalid();
    if (offset === 8) {
      if (type !== 'IHDR' || length !== 13) throw invalid();
      size = { width: buf.readUInt32BE(offset + 8), height: buf.readUInt32BE(offset + 12) };
    }
    if (type === 'IDAT') sawData = true;
    if (PNG_KEEP.has(type)) parts.push(buf.subarray(offset, end));
    if (type === 'IEND') {
      if (!size || !sawData) throw invalid();
      return { ...size, data: Buffer.concat(parts) };
    }
    offset = end;
  }
  throw invalid();
}

function webpChunkSize(buf, offset) {
  return buf.readUInt32LE(offset + 4);
}

function inspectWebp(buf) {
  const riffSize = buf.readUInt32LE(4);
  if (riffSize + 8 > buf.length || riffSize < 4) throw invalid();
  const limit = riffSize + 8;
  const chunks = [];
  let offset = 12;
  let size = null;
  let vp8x = null;
  while (offset + 8 <= limit) {
    const type = buf.toString('latin1', offset, offset + 4);
    const length = webpChunkSize(buf, offset);
    const dataStart = offset + 8;
    const end = dataStart + length + (length % 2);
    if (dataStart + length > limit) throw invalid();
    const data = buf.subarray(dataStart, dataStart + length);
    if (type === 'VP8X') {
      if (length < 10) throw invalid();
      vp8x = chunks.length;
      size = { width: 1 + data.readUIntLE(4, 3), height: 1 + data.readUIntLE(7, 3) };
    } else if (type === 'VP8 ' && !size) {
      if (length < 10 || data[3] !== 0x9d || data[4] !== 0x01 || data[5] !== 0x2a) throw invalid();
      size = { width: data.readUInt16LE(6) & 0x3fff, height: data.readUInt16LE(8) & 0x3fff };
    } else if (type === 'VP8L' && !size) {
      if (length < 5 || data[0] !== 0x2f) throw invalid();
      size = {
        width: 1 + (((data[2] & 0x3f) << 8) | data[1]),
        height: 1 + (((data[4] & 0x0f) << 10) | (data[3] << 2) | ((data[2] & 0xc0) >> 6)),
      };
    }
    if (type !== 'EXIF' && type !== 'XMP ') {
      chunks.push(Buffer.from(buf.subarray(offset, Math.min(end, limit))));
    }
    offset = end;
  }
  if (!size || chunks.length === 0) throw invalid();
  if (vp8x !== null) chunks[vp8x][8] &= ~(0x08 | 0x04); // clear the EXIF and XMP flags
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(body.length + 4, 4);
  header.write('WEBP', 8, 'latin1');
  return { ...size, data: Buffer.concat([header, body]) };
}

/**
 * Validates an uploaded image and returns its type, dimensions and metadata-free bytes.
 * @param {Buffer} buf
 * @param {string | undefined} declaredType  The request Content-Type; must match the bytes.
 * @returns {{ mime: keyof typeof IMAGE_TYPES, ext: string, width: number, height: number, data: Buffer }}
 */
export function inspectImage(buf, declaredType) {
  const mime = sniffImageType(buf);
  if (!mime) throw invalid();
  if (declaredType && declaredType !== mime) {
    throw invalid('The file content does not match its declared image type.');
  }
  let result;
  try {
    if (mime === 'image/jpeg') result = inspectJpeg(buf);
    else if (mime === 'image/png') result = inspectPng(buf);
    else result = inspectWebp(buf);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw invalid(); // a read past the end of a truncated header
  }
  const { width, height } = result;
  if (!(width > 0 && height > 0)) throw invalid();
  if (width > MAX_IMAGE_SIDE || height > MAX_IMAGE_SIDE || width * height > MAX_IMAGE_PIXELS) {
    throw invalid(`Images can be at most ${MAX_IMAGE_SIDE} × ${MAX_IMAGE_SIDE} pixels.`);
  }
  return { mime, ext: IMAGE_TYPES[mime], width, height, data: result.data };
}
