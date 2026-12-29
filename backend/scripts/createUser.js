#!/usr/bin/env node
/**
 * Adds a dashboard account to the CLOUD database while public sign-up is closed. Run it yourself
 * on the development machine; it asks for the name, email and password (typing is hidden).
 *
 *   npm run cloud:add-user                       add an account to the live site
 *   node backend/scripts/createUser.js --test    try it on the isolated TEST_DB_* database
 *
 * It only adds: an email that already has an account is refused and nothing is changed.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { parseArgs, parseEnv } from 'node:util';
import { parseDatabaseConfig } from '../src/config/database.js';
import { createDatabasePool, withTransaction } from '../src/db/pool.js';
import { assertSafeTestDatabase } from '../src/db/testDatabaseGuard.js';
import { insertAuditLog } from '../src/modules/audit/audit.repository.js';
import { insertUser } from '../src/modules/auth/auth.repository.js';
import { registerBody } from '../src/modules/auth/auth.schemas.js';
import { hashPassword } from '../src/shared/security/passwords.js';

const BACKEND = fileURLToPath(new URL('..', import.meta.url));
const BCRYPT_COST = 12;

class InputError extends Error {}

function databaseConfig(test) {
  const file = join(BACKEND, test ? '.env' : '.env.cloud');
  if (!existsSync(file)) throw new InputError(`${file} does not exist`);
  const env = parseEnv(readFileSync(file, 'utf8'));
  const ca = env.CLOUD_DB_CA_PATH;
  if (ca && !isAbsolute(ca)) env.CLOUD_DB_CA_PATH = join(BACKEND, ca);
  const { config, issues } = parseDatabaseConfig(env, test ? 'TEST_DB_' : 'CLOUD_DB_');
  if (!config) throw new InputError(`invalid database settings:\n  - ${issues.join('\n  - ')}`);
  if (test) assertSafeTestDatabase(config, parseDatabaseConfig(env, 'DB_').config);
  else if (config.sslMode !== 'verify') throw new InputError('CLOUD_DB_SSL_MODE must be verify');
  return config;
}

async function askForAccount() {
  let hidden = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!hidden) process.stdout.write(chunk);
      done();
    },
  });
  const terminal = Boolean(process.stdin.isTTY);
  const rl = createInterface({ input: process.stdin, output, terminal });
  const lines = rl[Symbol.asyncIterator]();
  const ask = async (label, secret = false) => {
    process.stdout.write(label);
    hidden = secret;
    const { value, done } = await lines.next();
    hidden = false;
    if (secret) process.stdout.write('\n');
    if (done) throw new InputError('cancelled; nothing was changed');
    return value;
  };
  try {
    const name = await ask('Full name: ');
    const email = await ask('Email: ');
    const password = await ask('Password (at least 10 characters, not shown): ', true);
    if (password !== (await ask('Same password again: ', true))) {
      throw new InputError('the passwords do not match; nothing was changed');
    }
    const result = registerBody.safeParse({ name, email, password });
    if (!result.success) {
      throw new InputError(result.error.issues.map((issue) => issue.message).join(' '));
    }
    return result.data;
  } finally {
    rl.close();
  }
}

let pool;
try {
  const { values } = parseArgs({ options: { test: { type: 'boolean', default: false } } });
  const config = databaseConfig(values.test);
  const { name, email, password } = await askForAccount();
  const passwordHash = await hashPassword(password, BCRYPT_COST);
  pool = createDatabasePool(config);
  await withTransaction(pool, async (conn) => {
    const userId = await insertUser(conn, { name, email, passwordHash });
    await insertAuditLog(conn, {
      action: 'user.registered',
      resourceType: 'user',
      resourceId: userId,
      actorUserId: userId,
      requestId: randomUUID(),
    });
  });
  console.log(`add-user: done. ${email} can now sign in`);
} catch (error) {
  // Driver errors: code only; their messages can contain the host or user name.
  const message =
    error?.code === 'ER_DUP_ENTRY'
      ? 'an account with this email already exists; nothing was changed'
      : error instanceof InputError
        ? error.message
        : `failed (${error?.code ?? error?.message ?? 'UNKNOWN'})`;
  console.error(`add-user: ${message}`);
  process.exitCode = 1;
} finally {
  await pool?.end();
}
