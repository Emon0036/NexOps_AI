import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../src/shared/logger.js';
import { containsPattern } from '../src/shared/sql.js';
import {
  compressedAssets,
  createWebHost,
  escapeHtml,
  injectHead,
  renderHead,
} from '../src/web/webHost.js';
import { testConfig } from './helpers.js';

// Commerce E08 unit checks: search wildcards, share-metadata escaping and the web host switch.

describe('containsPattern', () => {
  it('treats user wildcards and backslashes as literal text', () => {
    expect(containsPattern('rose')).toBe('%rose%');
    expect(containsPattern('100%')).toBe('%100\\%%');
    expect(containsPattern('a_b\\c')).toBe('%a\\_b\\\\c%');
  });
});

describe('share metadata', () => {
  it('escapes every value it writes into the head', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;',
    );
    const head = renderHead({
      title: 'Rose "Mist" <b>',
      description: '</title><script>alert(1)</script>',
      url: 'https://shop.example/store/rose',
      image: 'https://shop.example/api/v1/media/a.jpg',
    });
    expect(head).not.toMatch(/<script|<b>/);
    expect(head).toContain('<meta name="twitter:card" content="summary_large_image" />');
    const page = injectHead(
      '<html><head><meta name="description" content="shell" /><title>NexOps AI</title></head></html>',
      head,
    );
    expect(page.match(/<title>/g)).toHaveLength(1);
    expect(page).not.toContain('content="shell"');
  });

  it('adds no Open Graph tags to noindex pages', () => {
    const head = renderHead({ title: 'Checkout', noindex: true });
    expect(head).toContain('noindex');
    expect(head).not.toContain('og:');
  });
});

describe('createWebHost', () => {
  it('is off unless WEB_DIST_DIR is set, and fails closed on a missing build', () => {
    expect(createWebHost({ config: testConfig(), db: null })).toBeNull();
    expect(() =>
      createWebHost({ config: testConfig({ WEB_DIST_DIR: 'Z:/no/such/dist' }), db: null }),
    ).toThrow(/WEB_DIST_DIR has no index.html/);
  });
});

describe('compressed assets', () => {
  it('sends built scripts compressed, and nothing outside the build', async () => {
    const dist = mkdtempSync(join(tmpdir(), 'nexops-dist-'));
    try {
      mkdirSync(join(dist, 'assets'));
      const script = 'export const greeting = "hello";\n'.repeat(200);
      writeFileSync(join(dist, 'assets', 'app-abc.js'), script);
      writeFileSync(join(dist, 'secret.js'), 'outside');
      const app = express();
      app.use(compressedAssets(dist));
      app.use((req, res) => res.status(404).send('next'));
      const get = (path, encoding) => request(app).get(path).set('Accept-Encoding', encoding);

      for (const encoding of ['br', 'gzip']) {
        const res = await get('/assets/app-abc.js', encoding).buffer(true);
        expect(res.status).toBe(200);
        expect(res.headers).toMatchObject({
          'content-encoding': encoding,
          'cache-control': 'public, max-age=31536000, immutable',
          vary: 'Accept-Encoding',
        });
        expect(res.headers['content-type']).toMatch(/javascript/);
        expect(Number(res.headers['content-length'])).toBeLessThan(script.length / 5);
      }
      expect((await get('/assets/app-abc.js', 'gzip')).text).toBe(script);
      expect((await get('/assets/app-abc.js', 'identity')).text).toBe('next');
      expect((await get('/assets/../secret.js', 'gzip')).text).toBe('next');
      expect((await get('/assets/%2e%2e/secret.js', 'gzip')).text).toBe('next');
    } finally {
      rmSync(dist, { recursive: true, force: true });
    }
  });
});

describe('database errors in the log', () => {
  it('keep the code and place, never the statement or its values', () => {
    const lines = [];
    const logger = createLogger({ logLevel: 'info' }, { write: (line) => lines.push(line) });
    const error = Object.assign(
      new Error("Duplicate entry 'person@example.test' for key 'uq_customer_accounts_email'"),
      {
        code: 'ER_DUP_ENTRY',
        errno: 1062,
        sql: "INSERT INTO customer_accounts (email) VALUES ('person@example.test')",
        sqlMessage: "Duplicate entry 'person@example.test' for key 'uq_customer_accounts_email'",
        // Postgres errors also carry the offending value in `detail`.
        detail: 'Key (email)=(person@example.test) already exists.',
      },
    );
    logger.error({ err: error }, 'unhandled error');
    expect(lines[0]).not.toMatch(/person@|INSERT INTO/);
    const { err } = JSON.parse(lines[0]);
    expect(err).toMatchObject({ code: 'ER_DUP_ENTRY', errno: 1062 });
    expect(err.stack).toContain('release.test.js');

    logger.error({ err: new TypeError('x is undefined') }, 'unhandled error');
    expect(JSON.parse(lines[1]).err.message).toBe('x is undefined');
  });

  it('redacts Postgres detail/hint even without sql/sqlMessage fields', () => {
    const lines = [];
    const logger = createLogger({ logLevel: 'info' }, { write: (line) => lines.push(line) });
    // A pg DatabaseError after the pool adapter mapped SQLSTATE 23505 -> ER_DUP_ENTRY:
    // no `sql`/`sqlMessage`, the offending value is in `detail` (and maybe `hint`).
    const error = Object.assign(
      new Error('duplicate key value violates unique constraint "uq_customer_accounts_email"'),
      {
        code: 'ER_DUP_ENTRY',
        sqlState: '23505',
        severity: 'ERROR',
        detail: 'Key (email)=(person@example.test) already exists.',
        hint: 'person@example.test is already registered.',
        constraint: 'uq_customer_accounts_email',
        table: 'customer_accounts',
        column: 'email',
      },
    );
    logger.error({ err: error }, 'unhandled error');
    expect(lines[0]).not.toMatch(/person@|already exists|already registered/);
    const { err } = JSON.parse(lines[0]);
    expect(err).toMatchObject({
      code: 'ER_DUP_ENTRY',
      sqlState: '23505',
      constraint: 'uq_customer_accounts_email',
      table: 'customer_accounts',
      column: 'email',
    });
    expect(err).not.toHaveProperty('detail');
    expect(err).not.toHaveProperty('hint');
    expect(err.stack).toContain('release.test.js');
  });
});

describe('injectHead', () => {
  it('writes store text with "$" in it as it is', () => {
    const page = injectHead(
      '<html><head><title>Shell</title></head><body></body></html>',
      renderHead({ title: 'Gifts $& more $` for $1' }),
    );
    expect(page).toContain('<title>Gifts $&amp; more $` for $1</title>');
    expect(page.match(/<\/head>/g)).toHaveLength(1);
  });
});
