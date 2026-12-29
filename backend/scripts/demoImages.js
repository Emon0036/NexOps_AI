import { deflateSync } from 'node:zlib';

/**
 * Tiny dependency-free PNG painter for demo product pictures. The images are plain illustrations
 * (a bottle or a garment on a soft gradient), generated locally so the demo ships no stock photos
 * and no third-party content. Replace them with real product photos for a customer-facing store.
 */

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}
const hex = (color) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

/** Signed-distance-ish helpers: true when (x, y) is inside the shape. */
const inRoundRect = (x, y, l, t, r, b, radius) => {
  if (x < l || x > r || y < t || y > b) return false;
  const cx = Math.min(Math.max(x, l + radius), r - radius);
  const cy = Math.min(Math.max(y, t + radius), b - radius);
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2;
};

const SHAPES = {
  bottle(x, y, w, h) {
    const cx = w / 2;
    if (inRoundRect(x, y, cx - 34, h * 0.2, cx + 34, h * 0.3, 8)) return 'cap';
    if (inRoundRect(x, y, cx - 20, h * 0.29, cx + 20, h * 0.37, 4)) return 'neck';
    if (inRoundRect(x, y, cx - w * 0.27, h * 0.36, cx + w * 0.27, h * 0.82, 36)) return 'body';
    return null;
  },
  garment(x, y, w, h) {
    const cx = w / 2;
    const top = h * 0.18;
    const neck = (x - cx) ** 2 / 34 ** 2 + (y - top) ** 2 / 26 ** 2 <= 1;
    if (neck) return null;
    // Sleeves
    if (y > top && y < top + h * 0.28) {
      const reach = w * 0.38 - (y - top) * 0.25;
      if (Math.abs(x - cx) < reach && Math.abs(x - cx) > w * 0.17) return 'cap';
    }
    // Body widening towards the hem
    const spread = w * 0.17 + Math.max(0, y - top - h * 0.25) * 0.22;
    if (y >= top && y <= h * 0.86 && Math.abs(x - cx) <= spread) return 'body';
    return null;
  },
};

/**
 * @param {{ shape: 'bottle' | 'garment', background: [string, string], body: string, accent: string }} spec
 * @returns {Buffer} PNG bytes, 480 × 600
 */
export function paintProduct({ shape, background, body, accent }, width = 480, height = 600) {
  const [top, bottom] = background.map(hex);
  const colors = { body: hex(body), cap: hex(accent), neck: mix(hex(body), [255, 255, 255], 0.35) };
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 3 + 1);
    raw[row] = 0; // filter: none
    const bg = mix(top, bottom, y / height);
    for (let x = 0; x < width; x += 1) {
      const part = SHAPES[shape](x, y, width, height);
      let color = part ? colors[part] : bg;
      // Soft highlight on the left of the shape, shadow under it.
      if (part === 'body' && x < width * 0.42) color = mix(color, [255, 255, 255], 0.12);
      if (!part && y > height * 0.84 && y < height * 0.88 && Math.abs(x - width / 2) < width * 0.3)
        color = mix(bg, [0, 0, 0], 0.08);
      const at = row + 1 + x * 3;
      raw[at] = color[0];
      raw[at + 1] = color[1];
      raw[at + 2] = color[2];
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // truecolor
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
