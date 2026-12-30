import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  copyMediaFiles,
  dumpDatabase,
  loadIntoEmptyDatabase,
  tableCounts,
} from '../../src/db/transfer.js';
import {
  createDatabaseMediaStorage,
  createLocalMediaStorage,
  newStorageKey,
} from '../../src/shared/storage/mediaStorage.js';
import { makePng } from '../fixtures/images.js';
import { TEST_ORIGIN } from '../helpers.js';
import { STRONG_PASSWORD, browser, buildDbApp } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  testDatabaseConfig,
  uniqueEmail,
} from './testDatabase.js';

let pool;
let business;
const dir = mkdtempSync(join(tmpdir(), 'nexops-cloud-'));
const dump = join(dir, 'copy.dump');
const NAME = "O'Neil; ৳ দোকান\nline two \\ 🧵";

async function addAsset(key, bytes) {
  await pool.execute(
    `INSERT INTO media_assets (business_id, storage_key, mime_type, byte_size, width, height, sha256)
     VALUES (?, ?, 'image/png', ?, 1, 1, ?)`,
    [business, key, bytes, 'a'.repeat(64)],
  );
}

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  const [row] = await pool.execute(
    'INSERT INTO businesses (name, category) VALUES (?, ?) RETURNING id',
    [NAME, 'Retail'],
  );
  business = row.insertId;
});
afterAll(async () => {
  await freshMigratedDatabase(pool);
  await pool.end();
  rmSync(dir, { recursive: true, force: true });
});

describe('images in the database', () => {
  it('stores, reads and removes the exact bytes, and never replaces an image', async () => {
    const storage = createDatabaseMediaStorage(pool);
    const key = newStorageKey('png');
    const data = randomBytes(5 * 1024 * 1024);
    await storage.put(key, data);
    expect(data.equals(await storage.get(key))).toBe(true);
    await expect(storage.put(key, Buffer.from('other'))).rejects.toMatchObject({
      code: 'ER_DUP_ENTRY',
    });
    await storage.remove(key);
    expect(await storage.get(key)).toBeNull();
    await expect(storage.get('../secret')).rejects.toThrow('Invalid storage key');
  });
});

describe('uploads with MEDIA_STORAGE_DRIVER=database', () => {
  it('saves and serves an image without touching the disk', async () => {
    const media = join(dir, 'unused');
    const { app } = buildDbApp(pool, {
      overrides: { MEDIA_STORAGE_DRIVER: 'database', MEDIA_LOCAL_DIR: media },
    });
    const owner = await browser(app);
    const account = { name: 'Photo Owner', email: uniqueEmail('photo'), password: STRONG_PASSWORD };
    expect((await owner.post('/api/v1/auth/register', account)).status).toBe(201);
    const created = await owner.post('/api/v1/businesses', { name: 'Photo Shop' });
    expect(created.status).toBe(201);
    const id = created.body.business.id;
    const image = makePng();
    const uploaded = await owner.agent
      .post(`/api/v1/businesses/${id}/media`)
      .set({ Origin: TEST_ORIGIN, 'X-CSRF-Token': owner.csrf, 'Content-Type': 'image/png' })
      .send(image);
    expect(uploaded.status).toBe(201);
    const served = await owner.get(uploaded.body.media.url);
    expect(served.status).toBe(200);
    expect(served.body.subarray(0, 8).equals(image.subarray(0, 8))).toBe(true);
    expect((await tableCounts(pool)).get('media_blobs')).toBe(1);
    expect(existsSync(media)).toBe(false);
  });
});

describe('copying a database', () => {
  it('brings every row back exactly, photos included', async () => {
    const blob = randomBytes(4096);
    const key = newStorageKey('png');
    await addAsset(key, blob.length);
    await createDatabaseMediaStorage(pool).put(key, blob);
    const before = await tableCounts(pool);
    await dumpDatabase(testDatabaseConfig(), dump);

    await resetTestDatabase(pool);
    const after = await loadIntoEmptyDatabase(pool, dump);
    expect([...after]).toEqual([...before]);
    const [[row]] = await pool.query('SELECT name FROM businesses ORDER BY id LIMIT 1');
    expect(row.name).toBe(NAME);
    expect(blob.equals(await createDatabaseMediaStorage(pool).get(key))).toBe(true);
  });

  it('refuses a database that holds data and leaves it alone', async () => {
    const before = await tableCounts(pool);
    await expect(loadIntoEmptyDatabase(pool, dump)).rejects.toThrow(/already holds data/);
    expect([...(await tableCounts(pool))]).toEqual([...before]);
  });

  it('accepts a database whose tables are all still empty', async () => {
    await freshMigratedDatabase(pool);
    const counts = await loadIntoEmptyDatabase(pool, dump);
    expect(counts.get('businesses')).toBe(2);
  });

  it('undoes everything when the dump is damaged or the counts are rejected', async () => {
    await resetTestDatabase(pool);
    // pg_dump custom format is binary: a truncated copy must be refused, not half-loaded.
    const broken = join(dir, 'broken.dump');
    const bytes = readFileSync(dump);
    writeFileSync(broken, bytes.subarray(0, Math.floor(bytes.length / 2)));
    await expect(loadIntoEmptyDatabase(pool, broken)).rejects.toThrow();
    expect((await tableCounts(pool)).size).toBe(0);
    await expect(
      loadIntoEmptyDatabase(pool, dump, () => {
        throw new Error('counts differ');
      }),
    ).rejects.toThrow('counts differ');
    expect((await tableCounts(pool)).size).toBe(0);
    expect((await loadIntoEmptyDatabase(pool, dump)).get('businesses')).toBe(2);
  });

  it('copies local image files once and reports missing ones', async () => {
    const media = join(dir, 'media');
    const present = newStorageKey('webp');
    const data = randomBytes(2048);
    await createLocalMediaStorage(media).put(present, data);
    await addAsset(present, data.length);
    await addAsset(newStorageKey('jpg'), 10);
    expect(await copyMediaFiles(pool, media)).toEqual({ copied: 1, missing: 1 });
    expect(await copyMediaFiles(pool, media)).toEqual({ copied: 0, missing: 1 });
    expect(data.equals(await createDatabaseMediaStorage(pool).get(present))).toBe(true);
  });
});
