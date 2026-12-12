import { describe, expect, it } from 'vitest';
import { parseDatabaseConfig } from '../src/config/database.js';
import { assertSafeTestDatabase } from '../src/db/testDatabaseGuard.js';

const remote = {
  DB_HOST: 'db.example.net',
  DB_NAME: 'nexops_app',
  DB_USER: 'nexops',
  DB_PASSWORD: 'correct-horse-battery',
};

function parse(overrides, options) {
  return parseDatabaseConfig({ ...remote, ...overrides }, 'DB_', options);
}

describe('parseDatabaseConfig', () => {
  it('defaults to verified TLS, port 3306 and a small pool', () => {
    const { config, issues } = parse({});
    expect(issues).toEqual([]);
    expect(config).toMatchObject({ port: 3306, sslMode: 'verify', connectionLimit: 5 });
  });

  it('reads another prefix (TEST_DB_) independently', () => {
    const { config } = parseDatabaseConfig(
      {
        TEST_DB_HOST: '127.0.0.1',
        TEST_DB_NAME: 'x_test',
        TEST_DB_USER: 'u',
        TEST_DB_PASSWORD: 'p',
      },
      'TEST_DB_',
    );
    expect(config).toMatchObject({ host: '127.0.0.1', database: 'x_test' });
  });

  it('treats empty values as missing', () => {
    expect(parse({ DB_HOST: '' }).issues).toEqual([expect.stringMatching(/^DB_HOST:/)]);
  });

  it.each([
    [{ DB_PORT: '0' }, /DB_PORT/],
    [{ DB_NAME: 'app; DROP TABLE users' }, /DB_NAME/],
    [{ DB_HOST: 'mysql://user:pw@host' }, /DB_HOST/],
    [{ DB_SSL_MODE: 'prefer' }, /DB_SSL_MODE/],
    [{ DB_CONNECTION_LIMIT: '500' }, /DB_CONNECTION_LIMIT/],
    [{ DB_CA_PATH: 'definitely/not/a/file.pem' }, /DB_CA_PATH: file not found/],
  ])('rejects %o', (overrides, pattern) => {
    expect(parse(overrides).issues.join('\n')).toMatch(pattern);
  });

  it('rejects a password containing whitespace (a pasted connection string)', () => {
    const { issues } = parse({ DB_PASSWORD: 'pw host=db.example.net' });
    expect(issues).toEqual(['DB_PASSWORD: contains whitespace; it should hold only the password']);
  });

  it('allows TLS to be disabled only for a local host outside production', () => {
    expect(parse({ DB_SSL_MODE: 'disabled' }).issues.join()).toMatch(/only allowed for a local/);
    expect(parse({ DB_SSL_MODE: 'disabled', DB_HOST: 'localhost' }).issues).toEqual([]);
    expect(
      parse({ DB_SSL_MODE: 'disabled', DB_HOST: 'localhost' }, { isProduction: true }).issues,
    ).toHaveLength(1);
  });

  it('never puts values in issue messages', () => {
    const { issues } = parse({ DB_PASSWORD: 'super secret value', DB_PORT: 'secret-port' });
    expect(issues.join('\n')).not.toMatch(/super|secret-port/);
  });
});

describe('assertSafeTestDatabase', () => {
  const local = { host: '127.0.0.1', port: 3306, database: 'nexops_test' };

  it('accepts a local database whose name ends in _test', () => {
    expect(() =>
      assertSafeTestDatabase(local, { ...local, host: 'db.example.net', database: 'nexops' }),
    ).not.toThrow();
  });

  it.each([
    [{ ...local, host: 'db.example.net' }, /must be a local server/],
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
