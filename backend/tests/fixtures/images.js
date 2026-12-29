import { crc32, deflateSync } from 'node:zlib';

/** Synthetic test images built in memory (no binary fixtures in the repo). */

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/**
 * A real, decodable solid-colour RGB PNG. `extraChunks` are inserted before IDAT, e.g. a tEXt
 * chunk to check that metadata is stripped.
 * `mark` draws a centred square (`size` is a fraction of the shorter side), so screenshots
 * show whether a crop keeps the subject in view.
 * @param {{ width?: number, height?: number, rgb?: [number, number, number], mark?: { rgb: [number, number, number], size?: number }, extraChunks?: [string, Buffer][] }} [options]
 */
export function makePng({
  width = 4,
  height = 4,
  rgb = [36, 32, 30],
  mark,
  extraChunks = [],
} = {}) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(width).fill(rgb).flat())]);
  let raw = Buffer.concat(Array(height).fill(row));
  if (mark) {
    const side = Math.round(Math.min(width, height) * (mark.size ?? 0.4));
    const [x0, y0] = [Math.floor((width - side) / 2), Math.floor((height - side) / 2)];
    raw = Buffer.from(raw);
    for (let y = y0; y < y0 + side; y += 1) {
      for (let x = x0; x < x0 + side; x += 1) {
        raw.set(mark.rgb, y * (width * 3 + 1) + 1 + x * 3);
      }
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    ...extraChunks.map(([type, data]) => pngChunk(type, data)),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function jpegSegment(marker, payload) {
  const head = Buffer.alloc(4);
  head[0] = 0xff;
  head[1] = marker;
  head.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([head, payload]);
}

/** JPEG byte layout (SOI, APP0, optional APP1 EXIF, SOF0, SOS, data, EOI) for parser tests. */
export function makeJpeg({ width = 640, height = 480, exif = true } = {}) {
  const sof = Buffer.alloc(15);
  sof[0] = 8;
  sof.writeUInt16BE(height, 1);
  sof.writeUInt16BE(width, 3);
  sof[5] = 3;
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    jpegSegment(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    ...(exif ? [jpegSegment(0xe1, Buffer.from('Exif\0\0GPS-SECRET-LOCATION', 'latin1'))] : []),
    jpegSegment(0xc0, sof),
    jpegSegment(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0])),
    Buffer.from([0x12, 0x34, 0x56, 0x78]),
    Buffer.from([0xff, 0xd9]),
  ]);
}

function riffChunk(type, data) {
  const head = Buffer.alloc(8);
  head.write(type, 0, 'latin1');
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data, data.length % 2 ? Buffer.from([0]) : Buffer.alloc(0)]);
}

/** Extended WebP layout (VP8X + VP8L + optional EXIF) for parser tests. */
export function makeWebp({ width = 300, height = 200, exif = true } = {}) {
  const vp8x = Buffer.alloc(10);
  vp8x[0] = exif ? 0x08 : 0;
  vp8x.writeUIntLE(width - 1, 4, 3);
  vp8x.writeUIntLE(height - 1, 7, 3);
  const vp8l = Buffer.from([0x2f, 0, 0, 0, 0, 0]);
  const body = Buffer.concat([
    riffChunk('VP8X', vp8x),
    riffChunk('VP8L', vp8l),
    ...(exif ? [riffChunk('EXIF', Buffer.from('GPS-SECRET-LOCATION', 'latin1'))] : []),
  ]);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(body.length + 4, 4);
  head.write('WEBP', 8, 'latin1');
  return Buffer.concat([head, body]);
}

export const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
  'utf8',
);
