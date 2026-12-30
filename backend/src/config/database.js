/**
 * Postgres connection settings, as URLs (Neon hands out URLs; splitting them into
 * host/user/password pieces only invites paste errors).
 *
 *   DATABASE_URL         app server — Neon *pooled* string (`-pooler` hostname)
 *   DIRECT_DATABASE_URL  migrations / pg_dump — Neon *direct* string (no `-pooler`);
 *                        session advisory locks do not survive PgBouncer transaction pooling
 *   TEST_DATABASE_URL    isolated test database (local only, name ends `_test`)
 *   CLOUD_DATABASE_URL   cloud:* commands — Neon direct string, in backend/.env.cloud
 *   DATABASE_POOL_MAX    app pool size (default 5; Neon's pooler multiplexes behind it)
 *
 * TLS: Neon certificates validate against the public CAs, so there is no CA file to
 * configure anymore. A non-loopback URL must carry `sslmode=verify-full` (Neon prints
 * `sslmode=require`; pg currently treats that as verify-full but warns on every start,
 * and pg v9 will weaken it — so we ask for the explicit spelling). Plain TCP is only
 * accepted for a loopback host outside production.
 */

/** TLS modes derived from the URL: `verify-full` = TLS with cert + host-name validation. */
export const DB_SSL_MODES = ['verify-full', 'disabled'];

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

/** @param {string} host */
export function isLoopbackHost(host) {
  return LOOPBACK_HOSTS.has(
    String(host)
      .toLowerCase()
      .replace(/^\[|\]$/g, ''),
  );
}

/**
 * @typedef {object} DatabaseConfig
 * @property {string} url             Full connection string (contains the password — never log it).
 * @property {string} host            Derived from the URL, for guards and log lines.
 * @property {number} port            Derived; 5432 when the URL omits it.
 * @property {string} database        Derived database name.
 * @property {string} user            Derived user name.
 * @property {string} password        Derived password (for pg_dump's PGPASSWORD; never argv/logs).
 * @property {'verify-full'|'disabled'} sslMode
 * @property {number} poolMax         Pool size cap (DATABASE_POOL_MAX for the app pool).
 * @property {number} connectionLimit Alias of poolMax, kept for existing callers.
 * @property {Readonly<DatabaseConfig>} [direct]  DIRECT_DATABASE_URL config, when configured.
 */

/**
 * Reads one database URL variable. Returns issues instead of throwing so callers can
 * merge them with other config errors. Issue messages name variables only, never values.
 *
 * @param {Record<string, string | undefined>} source
 * @param {string} name  e.g. 'DATABASE_URL'
 * @param {{ isProduction?: boolean, required?: boolean, poolMax?: number }} [options]
 * @returns {{ config?: Readonly<DatabaseConfig>, issues: string[] }}
 */
export function parseDatabaseUrl(
  source,
  name,
  { isProduction = false, required = true, poolMax = 5 } = {},
) {
  const raw = source[name];
  if (raw === undefined || raw === '') {
    return required ? { issues: [`${name}: is required`] } : { issues: [] };
  }
  if (/\s/.test(raw)) {
    // Whitespace almost always means a pasted extra line or a dashboard line-wrap.
    return { issues: [`${name}: contains whitespace; paste the connection string as one line`] };
  }

  let url;
  try {
    url = new URL(raw);
  } catch {
    return { issues: [`${name}: must be a postgresql:// connection string`] };
  }
  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    return { issues: [`${name}: must start with postgresql://`] };
  }

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  const user = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  const port = url.port === '' ? 5432 : Number(url.port);
  const sslmode = url.searchParams.get('sslmode');

  const issues = [];
  if (!host) issues.push(`${name}: has no host`);
  if (!database) issues.push(`${name}: has no database name (the part after the last /)`);
  if (database && !/^[A-Za-z0-9_]+$/.test(database)) {
    issues.push(`${name}: database name may contain only letters, digits and _`);
  }
  if (!user) issues.push(`${name}: has no user name`);
  if (!password) issues.push(`${name}: has no password`);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    issues.push(`${name}: port must be between 1 and 65535`);
  }

  const loopback = isLoopbackHost(host);
  let sslMode;
  if (sslmode === 'verify-full') {
    sslMode = 'verify-full';
  } else if (sslmode === null || sslmode === 'disable') {
    if (isProduction || !loopback) {
      issues.push(
        `${name}: must use TLS — add sslmode=verify-full (plain connections are only ` +
          'allowed for a local database outside production)',
      );
    }
    sslMode = 'disabled';
  } else {
    // 'require' is what Neon prints; make the operator spell verify-full so pg v9
    // cannot silently weaken it, and so startup stays warning-free.
    issues.push(
      `${name}: sslmode must be verify-full (change sslmode=${sslmode} to ` +
        'sslmode=verify-full; Neon certificates validate against the public CAs)',
    );
    sslMode = 'verify-full';
  }
  if (issues.length > 0) return { issues };

  return {
    issues: [],
    config: Object.freeze({
      url: raw,
      host,
      port,
      database,
      user,
      password,
      sslMode,
      poolMax,
      connectionLimit: poolMax,
    }),
  };
}

/**
 * Reads DATABASE_POOL_MAX. Returns issues instead of throwing, like parseDatabaseUrl.
 * @param {Record<string, string | undefined>} source
 * @returns {{ poolMax?: number, issues: string[] }}
 */
export function parsePoolMax(source) {
  const raw = source.DATABASE_POOL_MAX;
  if (raw === undefined || raw === '') return { poolMax: 5, issues: [] };
  const poolMax = Number(raw);
  if (!Number.isInteger(poolMax) || poolMax < 1 || poolMax > 50) {
    return { issues: ['DATABASE_POOL_MAX: must be a whole number between 1 and 50'] };
  }
  return { poolMax, issues: [] };
}

/**
 * The app database settings: DATABASE_URL (pooled) plus the optional
 * DIRECT_DATABASE_URL (migrations) and DATABASE_POOL_MAX, as one frozen config whose
 * `direct` property carries the direct-endpoint config when configured.
 * @param {Record<string, string | undefined>} source
 * @param {{ isProduction?: boolean }} [options]
 * @returns {{ config?: Readonly<DatabaseConfig>, issues: string[] }}
 */
export function parseAppDatabaseConfig(source, { isProduction = false } = {}) {
  const { poolMax, issues: poolIssues } = parsePoolMax(source);
  const app = parseDatabaseUrl(source, 'DATABASE_URL', { isProduction, poolMax: poolMax ?? 5 });
  const direct = parseDatabaseUrl(source, 'DIRECT_DATABASE_URL', {
    isProduction,
    required: false,
    poolMax: 2, // migrations/dumps hold one session; no need for a wide pool
  });
  const issues = [...poolIssues, ...app.issues, ...direct.issues];
  if (issues.length > 0 || !app.config) return { issues };
  return {
    issues: [],
    config: Object.freeze({
      ...app.config,
      ...(direct.config ? { direct: direct.config } : {}),
    }),
  };
}

/**
 * Compatibility shim for callers still passing the old MySQL prefixes. Maps
 * `DB_` → DATABASE_URL (+ DIRECT_DATABASE_URL / DATABASE_POOL_MAX),
 * `TEST_DB_` → TEST_DATABASE_URL, `CLOUD_DB_` → CLOUD_DATABASE_URL.
 * New code should call parseDatabaseUrl / parseAppDatabaseConfig directly.
 * @param {Record<string, string | undefined>} source
 * @param {string} prefix
 * @param {{ isProduction?: boolean }} [options]
 * @returns {{ config?: Readonly<DatabaseConfig>, issues: string[] }}
 */
export function parseDatabaseConfig(source, prefix, { isProduction = false } = {}) {
  if (prefix === 'DB_') return parseAppDatabaseConfig(source, { isProduction });
  if (prefix === 'TEST_DB_') return parseDatabaseUrl(source, 'TEST_DATABASE_URL');
  if (prefix === 'CLOUD_DB_') {
    return parseDatabaseUrl(source, 'CLOUD_DATABASE_URL', { isProduction });
  }
  return { issues: [`unknown database settings prefix: ${prefix}`] };
}
