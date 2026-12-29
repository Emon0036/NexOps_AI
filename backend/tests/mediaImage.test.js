import { describe, expect, it } from 'vitest';
import { inspectImage, sniffImageType } from '../src/modules/media/media.image.js';
import { STORAGE_KEY_PATTERN, newStorageKey } from '../src/shared/storage/mediaStorage.js';
import { makeJpeg, makePng, makeWebp, SVG } from './fixtures/images.js';

const code = (fn) => {
  try {
    fn();
  } catch (error) {
    return error.code;
  }
  return 'NO_ERROR';
};

describe('image validation', () => {
  it('accepts PNG, JPEG and WebP and reads their dimensions', () => {
    expect(inspectImage(makePng({ width: 7, height: 3 }), 'image/png')).toMatchObject({
      mime: 'image/png',
      ext: 'png',
      width: 7,
      height: 3,
    });
    expect(inspectImage(makeJpeg({ width: 640, height: 480 }), 'image/jpeg')).toMatchObject({
      mime: 'image/jpeg',
      width: 640,
      height: 480,
    });
    expect(inspectImage(makeWebp({ width: 300, height: 200 }), 'image/webp')).toMatchObject({
      mime: 'image/webp',
      width: 300,
      height: 200,
    });
  });

  it('strips location and text metadata but keeps image data', () => {
    const secret = 'GPS-SECRET-LOCATION';
    const png = makePng({ extraChunks: [['tEXt', Buffer.from(`Comment\0${secret}`)]] });
    const cleanPng = inspectImage(png, 'image/png').data;
    expect(png.includes(secret)).toBe(true);
    expect(cleanPng.includes(secret)).toBe(false);
    expect(cleanPng.includes(Buffer.from('IDAT'))).toBe(true);
    expect(cleanPng.length).toBe(makePng().length);

    const jpeg = inspectImage(makeJpeg(), 'image/jpeg').data;
    expect(jpeg.includes(secret)).toBe(false);
    expect(jpeg.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));

    const webp = inspectImage(makeWebp(), 'image/webp').data;
    expect(webp.includes(secret)).toBe(false);
    expect(webp.readUInt32LE(4)).toBe(webp.length - 8);
    expect(webp[20] & 0x08).toBe(0); // EXIF flag cleared in VP8X
  });

  it('rejects SVG, unknown bytes, mismatched types, truncation and huge dimensions', () => {
    expect(sniffImageType(SVG)).toBeNull();
    expect(code(() => inspectImage(SVG, 'image/png'))).toBe('INVALID_IMAGE');
    expect(code(() => inspectImage(Buffer.from('GIF89a....'), 'image/png'))).toBe('INVALID_IMAGE');
    expect(code(() => inspectImage(makePng(), 'image/jpeg'))).toBe('INVALID_IMAGE');
    expect(code(() => inspectImage(makePng().subarray(0, 40), 'image/png'))).toBe('INVALID_IMAGE');
    expect(code(() => inspectImage(makeJpeg().subarray(0, 30), 'image/jpeg'))).toBe(
      'INVALID_IMAGE',
    );
    expect(code(() => inspectImage(makeWebp().subarray(0, 20), 'image/webp'))).toBe(
      'INVALID_IMAGE',
    );
    expect(code(() => inspectImage(makeJpeg({ width: 7000, height: 10 }), 'image/jpeg'))).toBe(
      'INVALID_IMAGE',
    );
    expect(code(() => inspectImage(makeJpeg({ width: 0, height: 10 }), 'image/jpeg'))).toBe(
      'INVALID_IMAGE',
    );
  });

  it('generates storage keys that cannot contain path separators', () => {
    const key = newStorageKey('png');
    expect(key).toMatch(STORAGE_KEY_PATTERN);
    expect(STORAGE_KEY_PATTERN.test('../../etc/passwd.png')).toBe(false);
    expect(STORAGE_KEY_PATTERN.test(`${'a'.repeat(32)}.svg`)).toBe(false);
  });
});
