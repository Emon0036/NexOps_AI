import { describe, expect, it } from 'vitest';
import { parseDatabaseUrl } from '../src/config/database.js';
import { assertSafeTestDatabase } from '../src/db/testDatabaseGuard.js';

const NEON_POOLED =
  'postgresql://nexops_owner:correct-horse-battery@ep-example-123-pooler.ap-southeast-1.aws.neon.tech/nexops_app?sslmode=verify-full&channel_binding=require';

function parse(value, name = 'DATABASE_URL') {
  return parseDatabaseUrl({ [name]: value }, name);
}

describe('parseDatabaseUrl', () => {
  it('parses a remote Neon pooled URL with verified TLS and the default port', () => {
    const { config, issues } = parse(NEON_POOLED);
    expect(issues).toEqual([]);
    expect(config).toMatchObject({
      url: NEON_POOLED,
      host: 'ep-example-123-pooler.ap-southeast-1.aws.neon.tech',
      port: 5432,
      database: 'nexops_app',
      user: 'nexops_owner',
      sslMode: 'verify-full',
    });
  });

  it('reads TEST_DATABASE_URL independently of DATABASE_URL', () => {
    const { config, issues } = parseDatabaseUrl(
      {
        DATABASE_URL: NEON_POOLED,
        TEST_DATABASE_URL: 'postgresql://nexops:nexops@127.0.0.1:5432/nexops_test',
      },
      'TEST_DATABASE_URL',
    );
    expect(issues).toEqual([]);
    expect(config).toMatchObject({ host: '127.0.0.1', port: 5432, database: 'nexops_test' });
  });

  it('treats a missing or empty variable as an issue naming the variable', () => {
    for (const source of [{}, { DATABASE_URL: '' }]) {
      const { config, issues } = parseDatabaseUrl(source, 'DATABASE_URL');
      expect(config).toBeUndefined();
      expect(issues).toEqual([expect.stringMatching(/^DATABASE_URL:/)]);
    }
  });

  it('allows a loopback URL without sslmode (TLS disabled)', () => {
    for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
      const { config, issues } = parse(`postgresql://nexops:nexops@${host}/nexops_dev`);
      expect(issues).toEqual([]);
      expect(config).toMatchObject({ port: 5432, database: 'nexops_dev', sslMode: 'disabled' });
    }
  });

  it.each([
    // Remote hosts must verify the certificate in full; require is not enough.
    'postgresql://nexops:pw@db.example.net/nexops_app',
    'postgresql://nexops:pw@db.example.net/nexops_app?sslmode=require',
    'postgresql://nexops:pw@db.example.net/nexops_app?sslmode=disable',
    'not a connection string',
    'mysql://nexops:pw@db.example.net/nexops_app',
  ])('rejects %s', (value) => {
    const { config, issues } = parse(value);
    expect(config).toBeUndefined();
    expect(issues.join('\n')).toMatch(/DATABASE_URL/);
  });

  it('never puts the password in issue messages', () => {
    const { issues } = parse('postgresql://nexops:super-secret-value@db.example.net/nexops_app');
    expect(issues.join('\n')).toMatch(/DATABASE_URL/);
    expect(issues.join('\n')).not.toContain('super-secret-value');
    const malformed = parse('postgresql://nexops:super-secret-value@');
    expect(malformed.issues.join('\n')).not.toContain('super-secret-value');
  });
});

describe('assertSafeTestDatabase', () => {
  const local = { host: '127.0.0.1', port: 5432, database: 'nexops_test' };

  it('accepts a local database whose name ends in _test', () => {
    expect(() =>
      assertSafeTestDatabase(local, { ...local, host: 'db.example.net', database: 'nexops' }),
    ).not.toThrow();
  });

  it.each([
    [{ ...local, host: 'db.example.net' }, /must be a local server/],
    [{ ...local, host: 'ep-example-123.ap-southeast-1.aws.neon.tech' }, /local server|neon/i],
    [{ ...local, database: 'nexops' }, /must end with '_test'/],
  ])('refuses %o', (target, pattern) => {
    expect(() => assertSafeTestDatabase(target)).toThrow(pattern);
  });

  it('refuses the same database as the app, including localhost vs 127.0.0.1', () => {
    expect(() =>
      assertSafeTestDatabase(local, { ...local, host: 'localhost', database: 'NEXOPS_TEST' }),
    ).toThrow(/different database/);
  });

  it('refuses to run with NODE_ENV=production', () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      expect(() => assertSafeTestDatabase(local)).toThrow(/production/);
    } finally {
      process.env.NODE_ENV = previous;
    }
  });
});
