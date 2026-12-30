import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Storage keys are random and server-generated: 24 random bytes + a fixed image extension. */
export const STORAGE_KEY_PATTERN = /^[A-Za-z0-9_-]{32}\.(jpg|png|webp)$/;

/** @param {'jpg'|'png'|'webp'} ext */
export function newStorageKey(ext) {
  return `${randomBytes(24).toString('base64url')}.${ext}`;
}

function assertKey(key) {
  // The pattern has no separators or dots besides the extension, so a key can never leave the
  // storage directory.
  if (typeof key !== 'string' || !STORAGE_KEY_PATTERN.test(key)) {
    throw new Error('Invalid storage key');
  }
}

/**
 * @typedef {object} MediaStorage
 * @property {(key: string, data: Buffer) => Promise<void>} put  Fails if the key exists.
 * @property {(key: string) => Promise<Buffer | null>} get
 * @property {(key: string) => Promise<void>} remove
 */

/**
 * Local filesystem driver for development and single-server deployments. A deployment that runs
 * more than one instance or has ephemeral disks needs a durable driver with the same interface.
 * @param {string} dir
 * @returns {MediaStorage}
 */
export function createLocalMediaStorage(dir) {
  let ready;
  const ensureDir = () => (ready ??= mkdir(dir, { recursive: true }));
  return {
    async put(key, data) {
      assertKey(key);
      await ensureDir();
      const temp = join(dir, `.${key}.${randomBytes(6).toString('hex')}.tmp`);
      await writeFile(temp, data, { flag: 'wx' });
      await rename(temp, join(dir, key));
    },
    async get(key) {
      assertKey(key);
      try {
        return await readFile(join(dir, key));
      } catch (error) {
        if (error?.code === 'ENOENT') return null;
        throw error;
      }
    },
    async remove(key) {
      assertKey(key);
      await rm(join(dir, key), { force: true });
    },
  };
}

/**
 * Database driver (table media_blobs, migration 0033; data is Postgres bytea, returned by
 * the adapter as a Buffer) for hosts without a permanent disk. Images
 * then live and are backed up with the rest of the data.
 * @param {import('../../db/pool.js').PgPool} db
 * @returns {MediaStorage}
 */
export function createDatabaseMediaStorage(db) {
  return {
    async put(key, data) {
      assertKey(key);
      await db.execute('INSERT INTO media_blobs (storage_key, data) VALUES (?, ?)', [key, data]);
    },
    async get(key) {
      assertKey(key);
      const [rows] = await db.execute('SELECT data FROM media_blobs WHERE storage_key = ?', [key]);
      return rows[0]?.data ?? null;
    },
    async remove(key) {
      assertKey(key);
      await db.execute('DELETE FROM media_blobs WHERE storage_key = ?', [key]);
    },
  };
}

/**
 * Creates the configured media storage driver.
 * @param {import('../../config/env.js').MediaConfig} media
 * @param {import('../../db/pool.js').PgPool} [db]  Needed by the 'database' driver.
 * @returns {MediaStorage}
 */
export function createMediaStorage(media, db) {
  if (media.driver === 'database') return createDatabaseMediaStorage(db);
  if (media.driver === 'local') return createLocalMediaStorage(media.localDir);
  throw new Error(`Unsupported media storage driver: ${media.driver}`);
}
