import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { pingDatabase, withTransaction } from '../../src/db/pool.js';
import { createLogger } from '../../src/shared/logger.js';
import { testConfig } from '../helpers.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

let pool;

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
});
afterAll(async () => {
  if (!pool) return;
  await resetTestDatabase(pool);
  await pool.end();
});

async function insertUser(overrides = {}) {
  const user = {
    name: 'Test User',
    email: uniqueEmail(),
    password_hash: '$2b$12$placeholder',
    ...overrides,
  };
  const [result] = await pool.execute(
    'INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)',
    [user.name, user.email, user.password_hash],
  );
  return { id: result.insertId, ...user };
}

async function insertBusiness(name = 'Test Shop') {
  const [result] = await pool.execute('INSERT INTO businesses (name) VALUES (?)', [name]);
  return result.insertId;
}

async function insertSession(userId, overrides = {}) {
  const values = {
    refresh: randomBytes(32),
    previous: null,
    revokedAt: null,
    revokedReason: null,
    ...overrides,
  };
  return pool.execute(
    `INSERT INTO sessions (user_id, refresh_token_hash, previous_token_hash, expires_at, revoked_at, revoked_reason)
     VALUES (?, ?, ?, UTC_TIMESTAMP(3) + INTERVAL 7 DAY, ?, ?)`,
    [userId, values.refresh, values.previous, values.revokedAt, values.revokedReason],
  );
}

describe('session settings', () => {
  it('uses UTC, strict SQL mode and utf8mb4 on every connection', async () => {
    const [[row]] = await pool.query(
      'SELECT @@session.time_zone AS tz, @@session.sql_mode AS mode, @@character_set_client AS cs',
    );
    expect(row.tz).toBe('+00:00');
    expect(row.mode).toContain('STRICT_ALL_TABLES');
    expect(row.mode).toContain('NO_ENGINE_SUBSTITUTION');
    expect(row.cs).toBe('utf8mb4');
  });

  it('stores timestamps in UTC and returns them as Date values', async () => {
    const user = await insertUser();
    const [[row]] = await pool.execute(
      'SELECT created_at, UTC_TIMESTAMP(3) AS utc_now FROM users WHERE id = ?',
      [user.id],
    );
    expect(row.created_at).toBeInstanceOf(Date);
    expect(Math.abs(row.utc_now - row.created_at)).toBeLessThan(5_000);
    expect(Math.abs(Date.now() - row.created_at.getTime())).toBeLessThan(60_000);
  });

  it('returns BIGINT ids as strings, never floating-point numbers', async () => {
    const user = await insertUser();
    const [[row]] = await pool.execute('SELECT id FROM users WHERE id = ?', [user.id]);
    expect(typeof row.id).toBe('string');
  });
});

describe('UTF-8', () => {
  it('round-trips Bangla, emoji and other multi-byte text exactly', async () => {
    const name = 'রহিমের দোকান 🛍️ — Ñandú 中文';
    const id = await insertBusiness(name);
    const [[row]] = await pool.execute(
      'SELECT name, CHAR_LENGTH(name) AS chars FROM businesses WHERE id = ?',
      [id],
    );
    expect(row.name).toBe(name);
    expect(Number(row.chars)).toBe([...name].length);
  });

  it('stores SQL-looking input literally through parameters', async () => {
    const name = "x'); DROP TABLE users; --";
    const id = await insertBusiness(name);
    const [[row]] = await pool.execute('SELECT name FROM businesses WHERE id = ?', [id]);
    expect(row.name).toBe(name);
    const [[{ count }]] = await pool.query(
      "SELECT COUNT(*) AS count FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'users'",
    );
    expect(Number(count)).toBe(1);
  });
});

describe('users constraints', () => {
  it('rejects a duplicate email', async () => {
    const user = await insertUser();
    await expect(insertUser({ email: user.email })).rejects.toMatchObject({ code: 'ER_DUP_ENTRY' });
  });

  it.each([
    ['upper-case', 'Mixed.Case@Example.test'],
    ['padded', ' padded@example.test'],
    ['not an address', 'no-at-sign'],
  ])('rejects a non-normalized email (%s)', async (label, email) => {
    await expect(insertUser({ email })).rejects.toMatchObject({
      code: 'ER_CHECK_CONSTRAINT_VIOLATED',
    });
  });

  it('rejects a blank name and an unknown status', async () => {
    await expect(insertUser({ name: '   ' })).rejects.toMatchObject({
      code: 'ER_CHECK_CONSTRAINT_VIOLATED',
    });
    const user = await insertUser();
    await expect(
      pool.execute("UPDATE users SET status = 'superuser' WHERE id = ?", [user.id]),
    ).rejects.toMatchObject({ code: 'WARN_DATA_TRUNCATED' });
  });
});

describe('sessions constraints', () => {
  it('rejects a session for a user that does not exist', async () => {
    await expect(insertSession('999999999')).rejects.toMatchObject({
      code: 'ER_NO_REFERENCED_ROW_2',
    });
  });

  it('rejects duplicate refresh and previous token hashes', async () => {
    const user = await insertUser();
    const hash = randomBytes(32);
    await insertSession(user.id, { refresh: hash });
    await expect(insertSession(user.id, { refresh: hash })).rejects.toMatchObject({
      code: 'ER_DUP_ENTRY',
    });

    const previous = randomBytes(32);
    await insertSession(user.id, { previous });
    await expect(insertSession(user.id, { previous })).rejects.toMatchObject({
      code: 'ER_DUP_ENTRY',
    });
  });

  it('requires revoked_at and revoked_reason together', async () => {
    const user = await insertUser();
    await expect(
      insertSession(user.id, { revokedAt: new Date(), revokedReason: null }),
    ).rejects.toMatchObject({ code: 'ER_CHECK_CONSTRAINT_VIOLATED' });
    await expect(
      insertSession(user.id, { revokedAt: new Date(), revokedReason: 'logout' }),
    ).resolves.toBeDefined();
  });

  it('are deleted with their user', async () => {
    const user = await insertUser();
    await insertSession(user.id);
    await pool.execute('DELETE FROM users WHERE id = ?', [user.id]);
    const [[{ count }]] = await pool.execute(
      'SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?',
      [user.id],
    );
    expect(Number(count)).toBe(0);
  });
});

describe('businesses and membership constraints', () => {
  it('defaults currency to BDT and rejects a non-ISO currency', async () => {
    const id = await insertBusiness();
    const [[row]] = await pool.execute('SELECT currency, status FROM businesses WHERE id = ?', [
      id,
    ]);
    expect(row).toEqual({ currency: 'BDT', status: 'active' });
    await expect(
      pool.execute("INSERT INTO businesses (name, currency) VALUES ('x', 'bdt')"),
    ).rejects.toMatchObject({ code: 'ER_CHECK_CONSTRAINT_VIOLATED' });
  });

  it('rejects membership pointing at a missing business or user', async () => {
    const user = await insertUser();
    const business = await insertBusiness();
    await expect(
      pool.execute(
        "INSERT INTO business_members (business_id, user_id, role) VALUES (?, ?, 'viewer')",
        ['999999999', user.id],
      ),
    ).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });
    await expect(
      pool.execute(
        "INSERT INTO business_members (business_id, user_id, role) VALUES (?, ?, 'viewer')",
        [business, '999999999'],
      ),
    ).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });
  });

  it('allows one membership per user and business, with a known role only', async () => {
    const user = await insertUser();
    const business = await insertBusiness();
    const sql = 'INSERT INTO business_members (business_id, user_id, role) VALUES (?, ?, ?)';
    await pool.execute(sql, [business, user.id, 'agent']);
    await expect(pool.execute(sql, [business, user.id, 'viewer'])).rejects.toMatchObject({
      code: 'ER_DUP_ENTRY',
    });
    const other = await insertBusiness();
    await expect(pool.execute(sql, [other, user.id, 'admin'])).rejects.toMatchObject({
      code: 'WARN_DATA_TRUNCATED',
    });
  });

  it('refuses to delete a user or business that still has memberships', async () => {
    const user = await insertUser();
    const business = await insertBusiness();
    await pool.execute(
      "INSERT INTO business_members (business_id, user_id, role) VALUES (?, ?, 'owner')",
      [business, user.id],
    );
    await expect(pool.execute('DELETE FROM users WHERE id = ?', [user.id])).rejects.toMatchObject({
      code: 'ER_ROW_IS_REFERENCED_2',
    });
    await expect(
      pool.execute('DELETE FROM businesses WHERE id = ?', [business]),
    ).rejects.toMatchObject({
      code: 'ER_ROW_IS_REFERENCED_2',
    });
  });
});

describe('audit_logs constraints', () => {
  const sql = `INSERT INTO audit_logs (business_id, actor_user_id, action, resource_type, request_id, safe_metadata)
               VALUES (?, ?, ?, 'business', 'req-1', ?)`;

  it('accepts account-level events without a business and keeps the row when the actor is deleted', async () => {
    const user = await insertUser();
    const [result] = await pool.execute(sql, [
      null,
      user.id,
      'user.login',
      JSON.stringify({ ok: true }),
    ]);
    await pool.execute('DELETE FROM users WHERE id = ?', [user.id]);
    const [[row]] = await pool.execute(
      'SELECT actor_user_id, safe_metadata FROM audit_logs WHERE id = ?',
      [result.insertId],
    );
    expect(row).toEqual({ actor_user_id: null, safe_metadata: { ok: true } });
  });

  it('rejects a malformed action, non-object metadata and an unknown business', async () => {
    await expect(pool.execute(sql, [null, null, 'User Login', null])).rejects.toMatchObject({
      code: 'ER_CHECK_CONSTRAINT_VIOLATED',
    });
    await expect(pool.execute(sql, [null, null, 'user.login', '[1,2]'])).rejects.toMatchObject({
      code: 'ER_CHECK_CONSTRAINT_VIOLATED',
    });
    await expect(pool.execute(sql, ['999999999', null, 'user.login', null])).rejects.toMatchObject({
      code: 'ER_NO_REFERENCED_ROW_2',
    });
  });
});

describe('withTransaction', () => {
  it('commits a business and its owner membership together', async () => {
    const user = await insertUser();
    const businessId = await withTransaction(pool, async (connection) => {
      const [business] = await connection.execute('INSERT INTO businesses (name) VALUES (?)', [
        'Tx Shop',
      ]);
      await connection.execute(
        "INSERT INTO business_members (business_id, user_id, role) VALUES (?, ?, 'owner')",
        [business.insertId, user.id],
      );
      return business.insertId;
    });
    const [[row]] = await pool.execute(
      'SELECT role FROM business_members WHERE business_id = ? AND user_id = ?',
      [businessId, user.id],
    );
    expect(row.role).toBe('owner');
  });

  it('rolls back every row when a later statement fails', async () => {
    const name = `Rollback Shop ${Date.now()}`;
    const failure = withTransaction(pool, async (connection) => {
      const [business] = await connection.execute('INSERT INTO businesses (name) VALUES (?)', [
        name,
      ]);
      await connection.execute(
        "INSERT INTO business_members (business_id, user_id, role) VALUES (?, ?, 'owner')",
        [business.insertId, '999999999'],
      );
    });
    await expect(failure).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });
    const [[{ count }]] = await pool.execute(
      'SELECT COUNT(*) AS count FROM businesses WHERE name = ?',
      [name],
    );
    expect(Number(count)).toBe(0);
  });
});

describe('readiness and connection failure against real MySQL', () => {
  it('reports ready when the test database answers', async () => {
    const config = testConfig();
    const app = createApp({ config, logger: createLogger(config), db: pool });
    const res = await request(app).get('/api/v1/health/ready');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ready' });
  });

  it('fails cleanly with wrong credentials and leaks nothing', async () => {
    const bad = createTestPool({ password: 'definitely-wrong-password' });
    const logged = [];
    const logger = { warn: (entry) => logged.push(JSON.stringify(entry)) };
    try {
      expect(await pingDatabase(bad, { logger })).toBe(false);
      expect(logged.join('')).toContain('ER_ACCESS_DENIED_ERROR');
      expect(logged.join('')).not.toContain('definitely-wrong-password');
    } finally {
      await bad.end();
    }
  });
});
