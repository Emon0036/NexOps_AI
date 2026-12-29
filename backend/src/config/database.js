import { existsSync } from 'node:fs';
import { z } from 'zod';

/** TLS modes. `verify` = TLS with certificate and host-name validation; `disabled` = plain TCP. */
export const DB_SSL_MODES = ['verify', 'disabled'];

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

/** @param {string} host */
export function isLoopbackHost(host) {
  return LOOPBACK_HOSTS.has(host.toLowerCase());
}

const identifier = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_$-]+$/, 'may contain only letters, digits, _, $ and -');

/**
 * Rebuilds a PEM bundle pasted into a single environment variable: hosting dashboards may turn its
 * line breaks into spaces or literal "\n". Returns undefined when there is no certificate in it.
 * @param {string} text
 */
export function normalizeCertificate(text) {
  const blocks = [
    ...text
      .replaceAll('\\n', '\n')
      .matchAll(/-----BEGIN CERTIFICATE-----([A-Za-z0-9+/=\s]+)-----END CERTIFICATE-----/g),
  ].map(([, body]) =>
    body
      .replace(/\s+/g, '')
      .match(/.{1,64}/g)
      ?.join('\n'),
  );
  if (blocks.length === 0 || blocks.some((body) => !body)) return undefined;
  return blocks
    .map((body) => `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----\n`)
    .join('');
}

const databaseSchema = z.object({
  HOST: z
    .string()
    .min(1)
    .max(255)
    .regex(/^[A-Za-z0-9.:-]+$/, 'must be a host name or IP address'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3306),
  NAME: identifier,
  USER: z.string().min(1).max(64),
  PASSWORD: z.string().min(1).max(256),
  SSL_MODE: z.enum(DB_SSL_MODES).default('verify'),
  CA_PATH: z.string().min(1).optional(),
  CA_CERT: z.string().min(1).max(20_000).optional(),
  CONNECTION_LIMIT: z.coerce.number().int().min(1).max(50).default(5),
});

/**
 * @typedef {object} DatabaseConfig
 * @property {string} host
 * @property {number} port
 * @property {string} database
 * @property {string} user
 * @property {string} password
 * @property {'verify'|'disabled'} sslMode
 * @property {string} [caPath]  PEM bundle used instead of the system CAs when the provider requires it.
 * @property {string} [caCert]  The same bundle as text, for hosts where adding a file is awkward.
 * @property {number} connectionLimit
 */

/**
 * Reads one set of MySQL settings, e.g. prefix `DB_` (app) or `TEST_DB_` (isolated tests).
 * Returns issues instead of throwing so callers can merge them with other config errors.
 * Issue messages name variables only, never their values.
 * @param {Record<string, string | undefined>} source
 * @param {string} prefix
 * @param {{ isProduction?: boolean }} [options]
 * @returns {{ config?: Readonly<DatabaseConfig>, issues: string[] }}
 */
export function parseDatabaseConfig(source, prefix, { isProduction = false } = {}) {
  const raw = {};
  for (const key of Object.keys(databaseSchema.shape)) {
    const value = source[prefix + key];
    // Treat empty strings like unset so blank lines in .env fall back to defaults or fail clearly.
    if (value !== undefined && value !== '') raw[key] = value;
  }

  const result = databaseSchema.safeParse(raw);
  if (!result.success) {
    return {
      issues: result.error.issues.map(
        (issue) => `${prefix}${issue.path.join('.')}: ${issue.message}`,
      ),
    };
  }

  const db = result.data;
  const issues = [];
  if (/\s/.test(db.PASSWORD)) {
    // A password with whitespace is almost always a pasted connection string or extra line.
    issues.push(`${prefix}PASSWORD: contains whitespace; it should hold only the password`);
  }
  if (db.SSL_MODE === 'disabled' && (isProduction || !isLoopbackHost(db.HOST))) {
    issues.push(
      `${prefix}SSL_MODE: 'disabled' is only allowed for a local (loopback) host outside production`,
    );
  }
  if (db.CA_PATH && !existsSync(db.CA_PATH)) {
    issues.push(`${prefix}CA_PATH: file not found`);
  }
  const caCert = db.CA_CERT ? normalizeCertificate(db.CA_CERT) : undefined;
  if (db.CA_CERT && !caCert) {
    issues.push(`${prefix}CA_CERT: must hold the whole certificate, BEGIN and END lines included`);
  }
  if (db.CA_CERT && db.CA_PATH) {
    issues.push(`${prefix}CA_CERT: set either ${prefix}CA_CERT or ${prefix}CA_PATH, not both`);
  }
  if (issues.length > 0) return { issues };

  return {
    issues: [],
    config: Object.freeze({
      host: db.HOST,
      port: db.PORT,
      database: db.NAME,
      user: db.USER,
      password: db.PASSWORD,
      sslMode: db.SSL_MODE,
      caPath: db.CA_PATH,
      caCert,
      connectionLimit: db.CONNECTION_LIMIT,
    }),
  };
}
