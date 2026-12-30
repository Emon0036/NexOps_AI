import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  MigrationError,
  countPendingMigrations,
  loadMigrations,
  planMigrations,
  splitStatements,
} from '../src/db/migrator.js';

const tempDirs = [];
function migrationDir(files) {
  const dir = mkdtempSync(join(tmpdir(), 'nexops-migrations-'));
  tempDirs.push(dir);
  for (const [name, sql] of Object.entries(files)) writeFileSync(join(dir, name), sql);
  return dir;
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('splitStatements', () => {
  it('splits on line-ending semicolons and drops comment lines', () => {
    const sql =
      '-- header; not a statement\nCREATE TABLE a (x INT);\n\nCREATE TABLE b (\n  y INT\n);';
    expect(splitStatements(sql)).toEqual([
      'CREATE TABLE a (x INT)',
      'CREATE TABLE b (\n  y INT\n)',
    ]);
  });

  it('keeps semicolons inside a line', () => {
    expect(splitStatements("INSERT INTO t VALUES ('a;b');")).toEqual([
      "INSERT INTO t VALUES ('a;b')",
    ]);
  });
});

describe('loadMigrations', () => {
  it('loads the repository migrations in order with stable checksums', () => {
    const migrations = loadMigrations();
    expect(migrations.map((m) => m.name)).toEqual([
      '0001_create_users',
      '0002_create_sessions',
      '0003_create_businesses',
      '0004_create_business_members',
      '0005_create_audit_logs',
      '0006_create_business_invitations',
      '0007_create_phase05_tables',
      '0008_create_messenger_inbox',
      '0009_create_meta_webhook_events',
      '0010_create_meta_oauth_flows',
      '0011_add_contact_profile_checked_at',
      '0012_create_ai_tables',
      '0013_add_ai_autopilot',
      '0014_add_ai_assistant_usage',
      '0015_add_message_receipts',
      '0016_create_storefront',
      '0017_add_storefront_look',
      '0018_add_checkout',
      '0019_add_web_chat',
      '0020_external_stores',
      '0021_order_operations',
      '0022_performance_indexes',
      '0023_shared_store',
      '0024_storefront_revisions',
      '0025_customer_accounts',
      '0026_customer_shopping',
      '0027_store_promotions_community',
      '0028_order_checkout',
      '0029_store_chat_scope',
      '0030_return_reasons',
      '0031_external_variants',
      '0032_order_requests',
      '0033_media_blobs',
      '0034_add_messenger_scan_mode',
      '0035_add_unknown_delivery_review',
    ]);
    for (const migration of migrations) {
      expect(migration.checksum).toMatch(/^[0-9a-f]{64}$/);
      expect(migration.statements.length).toBeGreaterThan(0);
    }
  });

  it('gives the same checksum for CRLF and LF line endings', () => {
    const lf = loadMigrations(migrationDir({ '0001_a.sql': 'SELECT 1;\nSELECT 2;\n' }));
    const crlf = loadMigrations(migrationDir({ '0001_a.sql': 'SELECT 1;\r\nSELECT 2;\r\n' }));
    expect(crlf[0].checksum).toBe(lf[0].checksum);
  });

  it.each([
    [{ '1_users.sql': 'SELECT 1;' }, /must look like 0001_name.sql/],
    [{ '0001_Users.sql': 'SELECT 1;' }, /must look like/],
    [{ '0001_a.sql': 'SELECT 1;', '0001_b.sql': 'SELECT 1;' }, /Duplicate migration version 0001/],
    [{ '0001_a.sql': '-- nothing here\n' }, /is empty/],
  ])('rejects %o', (files, pattern) => {
    expect(() => loadMigrations(migrationDir(files))).toThrow(pattern);
  });
});

describe('planMigrations', () => {
  const files = loadMigrations(
    migrationDir({
      '0001_a.sql': 'SELECT 1;',
      '0002_b.sql': 'SELECT 2;',
      '0003_c.sql': 'SELECT 3;',
    }),
  );
  const row = (m) => ({ version: m.version, name: m.name, checksum: m.checksum });

  it('returns only unapplied migrations, and nothing on a re-run', () => {
    expect(planMigrations(files, [row(files[0])]).map((m) => m.name)).toEqual(['0002_b', '0003_c']);
    expect(planMigrations(files, files.map(row))).toEqual([]);
  });

  it('refuses an applied migration whose file changed', () => {
    const edited = { ...row(files[0]), checksum: '0'.repeat(64) };
    expect(() => planMigrations(files, [edited])).toThrow(MigrationError);
    expect(() => planMigrations(files, [edited])).toThrow(/changed after it was applied/);
  });

  it('refuses an applied migration missing from the checkout', () => {
    const ghost = { version: '0009', name: '0009_ghost', checksum: 'x' };
    expect(() => planMigrations(files, [ghost])).toThrow(/has no file/);
  });

  it('accepts a database updated by a later release only when asked (rollback)', () => {
    const later = { version: '0009', name: '0009_later', checksum: 'x' };
    const applied = [...files.map(row), later];
    expect(() => planMigrations(files, applied)).toThrow(/has no file/);
    expect(planMigrations(files, applied, { allowNewer: true })).toEqual([]);
    // A gap inside this build's own range is still an error.
    expect(() =>
      planMigrations([files[0], files[2]], files.map(row), { allowNewer: true }),
    ).toThrow(/has no file/);
  });

  it('refuses a new migration numbered before the latest applied one', () => {
    expect(() => planMigrations(files, [row(files[0]), row(files[2])])).toThrow(
      /older than the latest/,
    );
  });
});

describe('countPendingMigrations', () => {
  it('counts everything on an empty database and passes other errors on', async () => {
    const dir = migrationDir({ '0001_a.sql': 'SELECT 1;', '0002_b.sql': 'SELECT 1;' });
    const failing = (code) => ({
      query: async () => {
        throw Object.assign(new Error(code), { code });
      },
    });
    // A missing history table is SQLSTATE 42P01 in Postgres.
    expect(await countPendingMigrations(failing('42P01'), dir)).toBe(2);
    await expect(countPendingMigrations(failing('ECONNREFUSED'), dir)).rejects.toThrow();
  });
});
