import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { normalizeCertificate, parseDatabaseConfig } from '../src/config/database.js';
import { dumpStatements, isCompleteDump } from '../src/db/transfer.js';
import { buildTestApp } from './helpers.js';

const BODY = `${'A'.repeat(64)}\n${'b'.repeat(20)}==`;
const PEM = `-----BEGIN CERTIFICATE-----\n${BODY}\n-----END CERTIFICATE-----\n`;

describe('CA certificate given as text', () => {
  it.each([
    ['as downloaded', PEM],
    ['with Windows line endings', PEM.replaceAll('\n', '\r\n')],
    ['pasted into one line', PEM.replaceAll('\n', ' ')],
    ['with escaped line breaks', PEM.replaceAll('\n', '\\n')],
  ])('is rebuilt %s', (_label, text) => {
    expect(normalizeCertificate(text)).toBe(PEM);
  });

  it('keeps every certificate of a bundle', () => {
    expect(normalizeCertificate(PEM + PEM)).toBe(PEM + PEM);
  });

  it('refuses incomplete text, and a file and text together, without echoing the value', () => {
    const env = { DB_HOST: 'db.example.com', DB_NAME: 'app', DB_USER: 'app', DB_PASSWORD: 'pw' };
    const bad = parseDatabaseConfig({ ...env, DB_CA_CERT: 'MIIB-not-a-cert' }, 'DB_');
    expect(bad.issues.join()).toMatch(/DB_CA_CERT: must hold the whole certificate/);
    expect(bad.issues.join()).not.toContain('MIIB');
    const both = parseDatabaseConfig(
      { ...env, DB_CA_CERT: PEM, DB_CA_PATH: import.meta.filename },
      'DB_',
    );
    expect(both.issues.join()).toMatch(/not both/);
    expect(parseDatabaseConfig({ ...env, DB_CA_CERT: PEM }, 'DB_').config.caCert).toBe(PEM);
  });
});

describe('visitor address behind the hosting platform', () => {
  const hits = async (app, headers) =>
    (await request(app).get('/api/v1/nowhere').set(headers)).headers.ratelimit;
  const remaining = (header) => Number(/r=(\d+)/.exec(header)[1]);

  it('counts each visitor separately by the platform header', async () => {
    const app = buildTestApp({ CLIENT_IP_HEADER: 'cf-connecting-ip', TRUST_PROXY_HOPS: '1' });
    const from = (ip) => ({ 'CF-Connecting-IP': ip, 'X-Forwarded-For': '198.51.100.1' });
    const first = remaining(await hits(app, from('203.0.113.1')));
    expect(remaining(await hits(app, from('203.0.113.1')))).toBe(first - 1);
    expect(remaining(await hits(app, from('203.0.113.2')))).toBe(first);
    // Not an address: Express's own value is used instead.
    expect(remaining(await hits(app, from('nonsense')))).toBe(first);
    expect(remaining(await hits(app, from('nonsense-2')))).toBe(first - 1);
  });

  it('ignores the header unless it is switched on', async () => {
    const app = buildTestApp();
    const first = remaining(await hits(app, { 'CF-Connecting-IP': '203.0.113.1' }));
    expect(remaining(await hits(app, { 'CF-Connecting-IP': '203.0.113.2' }))).toBe(first - 1);
  });
});

describe('reading a database copy', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nexops-dump-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const file = (name, text) => {
    writeFileSync(join(dir, name), text);
    return join(dir, name);
  };

  it('yields whole statements, also when a value holds a semicolon', async () => {
    const path = file(
      'ok.sql',
      "-- header\nCREATE TABLE a (\n  x TEXT\n);\nINSERT INTO a VALUES ('p;\\nq; r');\n-- Dump completed on today\n",
    );
    expect(await Array.fromAsync(dumpStatements(path))).toEqual([
      'CREATE TABLE a (\n  x TEXT\n)',
      "INSERT INTO a VALUES ('p;\\nq; r')",
    ]);
    expect(await isCompleteDump(path)).toBe(true);
  });

  it('refuses a cut-off file and one that switches databases', async () => {
    const cut = file('cut.sql', 'CREATE TABLE a (\n  x INT\n');
    expect(await isCompleteDump(cut)).toBe(false);
    await expect(Array.fromAsync(dumpStatements(cut))).rejects.toThrow(/middle of a statement/);
    await expect(
      Array.fromAsync(dumpStatements(file('use.sql', 'USE `other`;\n'))),
    ).rejects.toThrow(/switches/);
  });
});
