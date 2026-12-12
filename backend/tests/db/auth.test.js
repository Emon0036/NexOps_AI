import { SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TEST_ORIGIN } from '../helpers.js';
import { STRONG_PASSWORD, browser, buildDbApp, refreshWithToken, setCookie } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

const NEW_PASSWORD = 'another good passphrase';
const EXPIRED_COOKIE = /Expires=Thu, 01 Jan 1970/;

let pool;
let app;
let config;

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
});
// A fresh app per test: rate-limit counters are per app instance, and the real limits (e.g. 10
// sign-ups per hour per IP) would otherwise trip across tests. The database is shared.
beforeEach(() => {
  ({ app, config } = buildDbApp(pool));
});
afterAll(async () => {
  if (!pool) return;
  await resetTestDatabase(pool);
  await pool.end();
});

async function registered(overrides = {}, targetApp = app) {
  const client = await browser(targetApp);
  const body = {
    name: 'Rahim Uddin',
    email: uniqueEmail(),
    password: STRONG_PASSWORD,
    ...overrides,
  };
  const res = await client.post('/api/v1/auth/register', body);
  return { client, res, ...body };
}

async function latestSessionId(userId) {
  const [[row]] = await pool.execute('SELECT MAX(id) AS id FROM sessions WHERE user_id = ?', [
    userId,
  ]);
  return String(row.id);
}

async function auditActions(userId) {
  const [rows] = await pool.execute(
    'SELECT action FROM audit_logs WHERE actor_user_id = ? ORDER BY id',
    [userId],
  );
  return rows.map((r) => r.action);
}

function expectNoSecrets(res) {
  const text = JSON.stringify(res.body ?? '') + (res.text ?? '');
  for (const leak of [
    'password_hash',
    '$2b$',
    'SELECT ',
    'INSERT ',
    'sqlMessage',
    'stack',
    STRONG_PASSWORD,
  ]) {
    expect(text).not.toContain(leak);
  }
}

describe('registration', () => {
  it('creates a normalized account with a bcrypt hash and starts a session', async () => {
    const email = `  New.User.${Date.now()}@Example.TEST `;
    const { client, res } = await registered({ email });
    const normalized = email.trim().toLowerCase();

    expect(res.status).toBe(201);
    expect(res.body.user).toEqual({
      id: expect.any(String),
      name: 'Rahim Uddin',
      email: normalized,
    });
    expectNoSecrets(res);

    const access = setCookie(res, 'nexops_access');
    const refresh = setCookie(res, 'nexops_refresh');
    expect(access.line).toMatch(/HttpOnly/);
    expect(access.line).toMatch(/SameSite=Lax/);
    expect(access.line).not.toMatch(/Secure/); // explicit local-development exception (http)
    expect(refresh.line).toMatch(/HttpOnly/);
    expect(refresh.line).toMatch(/Path=\/api\/v1\/auth/);

    const [[row]] = await pool.execute('SELECT email, password_hash FROM users WHERE id = ?', [
      res.body.user.id,
    ]);
    expect(row.email).toBe(normalized);
    expect(row.password_hash).toMatch(/^\$2b\$04\$/);

    const me = await client.get('/api/v1/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.id).toBe(res.body.user.id);
    expect(me.headers['cache-control']).toBe('no-store');
    expect(await auditActions(res.body.user.id)).toEqual(['user.registered']);
  });

  it('stores only a SHA-256 hash of the refresh token', async () => {
    const { res } = await registered();
    const refresh = setCookie(res, 'nexops_refresh').value;
    const [[row]] = await pool.execute(
      'SELECT HEX(refresh_token_hash) AS h FROM sessions WHERE user_id = ?',
      [res.body.user.id],
    );
    const { createHash } = await import('node:crypto');
    expect(row.h).toBe(createHash('sha256').update(refresh).digest('hex').toUpperCase());
    expect(row.h).not.toContain(Buffer.from(refresh).toString('hex').toUpperCase());
  });

  it('rejects a duplicate email regardless of case', async () => {
    const { email } = await registered();
    const again = await registered({ email: email.toUpperCase() });
    expect(again.res.status).toBe(409);
    expect(again.res.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('rejects mass-assigned role, user_id, status and business_id and creates nothing', async () => {
    const email = uniqueEmail('mass');
    const { res } = await registered({
      email,
      role: 'owner',
      user_id: '1',
      status: 'active',
      business_id: '1',
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(res.body.error.details.issues[0].fields.sort()).toEqual([
      'business_id',
      'role',
      'status',
      'user_id',
    ]);
    const [[{ n }]] = await pool.execute('SELECT COUNT(*) AS n FROM users WHERE email = ?', [
      email,
    ]);
    expect(Number(n)).toBe(0);
  });

  it('rejects weak, too-long and missing fields without echoing the password', async () => {
    for (const password of ['short', 'Password123', 'ü'.repeat(40)]) {
      const { res } = await registered({ password });
      expect(res.status, password).toBe(400);
      expect(JSON.stringify(res.body)).not.toContain(password);
    }
    const client = await browser(app);
    expect((await client.post('/api/v1/auth/register', { email: uniqueEmail() })).status).toBe(400);
  });

  it('stores SQL-looking names literally', async () => {
    const name = "Robert'); DROP TABLE users;--";
    const { res } = await registered({ name });
    expect(res.status).toBe(201);
    expect(res.body.user.name).toBe(name);
    const [[{ n }]] = await pool.query(
      "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'users'",
    );
    expect(Number(n)).toBe(1);
  });

  it('is refused when REGISTRATION_MODE is closed', async () => {
    const closed = buildDbApp(pool, { overrides: { REGISTRATION_MODE: 'closed' } }).app;
    const { res } = await registered({}, closed);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('REGISTRATION_CLOSED');
  });

  it('requires the CSRF token like every state-changing route', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .set('Origin', TEST_ORIGIN)
      .send({ name: 'X', email: uniqueEmail(), password: STRONG_PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
  });
});

describe('login', () => {
  it('signs in, rotates the CSRF token, and replaces the previous session', async () => {
    const { email, res: reg } = await registered();
    const client = await browser(app);
    const before = client.csrf;

    const first = await client.post('/api/v1/auth/login', {
      email: email.toUpperCase(),
      password: STRONG_PASSWORD,
    });
    expect(first.status).toBe(200);
    expect(first.body.user.email).toBe(email);
    expect(first.body.csrfToken).not.toBe(before);
    expectNoSecrets(first);

    const firstSession = await latestSessionId(reg.body.user.id);
    expect(
      (await client.post('/api/v1/auth/login', { email, password: STRONG_PASSWORD })).status,
    ).toBe(200);
    const [[row]] = await pool.execute('SELECT revoked_reason FROM sessions WHERE id = ?', [
      firstSession,
    ]);
    expect(row.revoked_reason).toBe('logout');
    expect(await auditActions(reg.body.user.id)).toContain('auth.login');
  });

  it('gives one generic answer for a wrong password, an unknown email and a disabled account', async () => {
    const { email, res } = await registered();
    const disabled = await registered();
    await pool.execute("UPDATE users SET status = 'disabled' WHERE id = ?", [
      disabled.res.body.user.id,
    ]);

    const answers = [];
    for (const attempt of [
      { email, password: 'wrong password here' },
      { email: uniqueEmail('nobody'), password: STRONG_PASSWORD },
      { email: disabled.email, password: STRONG_PASSWORD },
    ]) {
      const client = await browser(app);
      const r = await client.post('/api/v1/auth/login', attempt);
      expect(r.status).toBe(401);
      expect(setCookie(r, 'nexops_access')).toBeUndefined();
      answers.push(JSON.stringify({ code: r.body.error.code, message: r.body.error.message }));
    }
    expect(new Set(answers).size).toBe(1);
    expect(JSON.parse(answers[0])).toEqual({
      code: 'INVALID_CREDENTIALS',
      message: 'Email or password is incorrect.',
    });
    expect(await auditActions(res.body.user.id)).toContain('auth.login_failed');
  });

  it('treats injection strings as plain invalid input', async () => {
    for (const email of ["' OR '1'='1' --", "admin@example.test' OR 1=1 #"]) {
      const client = await browser(app);
      const r = await client.post('/api/v1/auth/login', { email, password: "' OR '1'='1" });
      expect([400, 401]).toContain(r.status);
      expectNoSecrets(r);
    }
  });

  it('throttles repeated failures per account across clients without blocking others', async () => {
    const isolated = buildDbApp(pool).app; // fresh rate-limit stores
    const victim = await registered({}, isolated);
    const other = await registered({}, isolated);
    for (let i = 0; i < 5; i += 1) {
      const client = await browser(isolated);
      const r = await client.post('/api/v1/auth/login', {
        email: victim.email,
        password: 'wrong password!',
      });
      expect(r.status).toBe(401);
    }
    const blocked = await (
      await browser(isolated)
    ).post('/api/v1/auth/login', { email: victim.email, password: STRONG_PASSWORD });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    const fine = await (
      await browser(isolated)
    ).post('/api/v1/auth/login', { email: other.email, password: STRONG_PASSWORD });
    expect(fine.status).toBe(200);
  });
});

describe('protected requests', () => {
  const sign = ({ sub, sid }, { issuer = config.auth.jwtIssuer, exp = '15m' } = {}) =>
    new SignJWT({ sid })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(sub)
      .setIssuer(issuer)
      .setAudience(config.auth.jwtAudience)
      .setIssuedAt()
      .setExpirationTime(exp)
      .setJti('jti')
      .sign(new TextEncoder().encode(config.auth.jwtAccessSecret));
  const meWith = (token) =>
    request(app).get('/api/v1/auth/me').set('Cookie', `nexops_access=${token}`);

  it('answers 401 without a session cookie', async () => {
    const res = await request(app).get('/api/v1/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('rejects expired, wrong-issuer and tampered tokens even for a live session', async () => {
    const { res } = await registered();
    const sub = res.body.user.id;
    const sid = await latestSessionId(sub);
    const ok = await sign({ sub, sid });
    expect((await meWith(ok)).status).toBe(200);

    const expired = await sign({ sub, sid }, { exp: Math.floor(Date.now() / 1000) - 60 });
    expect((await meWith(expired)).status).toBe(401);
    expect((await meWith(await sign({ sub, sid }, { issuer: 'evil' }))).status).toBe(401);
    const [h, p, s] = ok.split('.');
    const swapped = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url')), sub: '1' }),
    ).toString('base64url');
    expect((await meWith(`${h}.${swapped}.${s}`)).status).toBe(401);
  });

  it("rejects a validly signed token that pairs a user with another user's session", async () => {
    const a = await registered();
    const b = await registered();
    const sid = await latestSessionId(b.res.body.user.id);
    expect((await meWith(await sign({ sub: a.res.body.user.id, sid }))).status).toBe(401);
  });

  it('refuses a revoked session and a disabled user on the next request', async () => {
    const { client, res } = await registered();
    await pool.execute(
      "UPDATE sessions SET revoked_at = UTC_TIMESTAMP(3), revoked_reason = 'logout' WHERE id = ?",
      [await latestSessionId(res.body.user.id)],
    );
    expect((await client.get('/api/v1/auth/me')).status).toBe(401);

    const second = await registered();
    await pool.execute("UPDATE users SET status = 'disabled' WHERE id = ?", [
      second.res.body.user.id,
    ]);
    expect((await second.client.get('/api/v1/auth/me')).status).toBe(401);
  });
});

describe('refresh rotation', () => {
  it('rotates the refresh token and keeps the session usable', async () => {
    const { client, res } = await registered();
    const old = setCookie(res, 'nexops_refresh').value;
    const r = await client.post('/api/v1/auth/refresh');
    expect(r.status).toBe(204);
    expect(setCookie(r, 'nexops_refresh').value).not.toBe(old);
    expect(setCookie(r, 'nexops_access')).toBeDefined();
    expect((await client.get('/api/v1/auth/me')).status).toBe(200);
  });

  it('treats reuse of the previous token within the grace window as a parallel refresh', async () => {
    const { client, res } = await registered();
    const old = setCookie(res, 'nexops_refresh').value;
    expect((await client.post('/api/v1/auth/refresh')).status).toBe(204);
    const raced = await refreshWithToken(app, old);
    expect(raced.status).toBe(409);
    expect(raced.body.error.code).toBe('REFRESH_CONFLICT');
    expect(setCookie(raced, 'nexops_refresh')).toBeUndefined();
    expect((await client.get('/api/v1/auth/me')).status).toBe(200);
  });

  it('revokes the session when an old refresh token is replayed after the grace window', async () => {
    const { client, res } = await registered();
    const userId = res.body.user.id;
    const old = setCookie(res, 'nexops_refresh').value;
    expect((await client.post('/api/v1/auth/refresh')).status).toBe(204);
    await pool.execute(
      'UPDATE sessions SET rotated_at = UTC_TIMESTAMP(3) - INTERVAL 5 MINUTE WHERE user_id = ?',
      [userId],
    );

    const replay = await refreshWithToken(app, old);
    expect(replay.status).toBe(401);
    expect(setCookie(replay, 'nexops_refresh').line).toMatch(EXPIRED_COOKIE);
    const [[row]] = await pool.execute('SELECT revoked_reason FROM sessions WHERE user_id = ?', [
      userId,
    ]);
    expect(row.revoked_reason).toBe('replay_detected');
    expect(await auditActions(userId)).toContain('auth.refresh_replay_detected');
    // Whoever holds the newer token is signed out too: the whole session is burned.
    expect((await client.get('/api/v1/auth/me')).status).toBe(401);
    expect((await client.post('/api/v1/auth/refresh')).status).toBe(401);
  });

  it('handles two simultaneous refreshes of one token: one rotates, one gets 409', async () => {
    const { res } = await registered();
    const token = setCookie(res, 'nexops_refresh').value;
    const [a, b] = await Promise.all([refreshWithToken(app, token), refreshWithToken(app, token)]);
    expect([a.status, b.status].sort()).toEqual([204, 409]);
    const [[row]] = await pool.execute('SELECT revoked_at FROM sessions WHERE user_id = ?', [
      res.body.user.id,
    ]);
    expect(row.revoked_at).toBeNull();
  });

  it('rejects unknown, malformed and empty refresh tokens', async () => {
    for (const token of ['A'.repeat(43), 'short', '']) {
      expect((await refreshWithToken(app, token)).status).toBe(401);
    }
  });

  it('rejects an expired session', async () => {
    const { client, res } = await registered();
    await pool.execute(
      'UPDATE sessions SET expires_at = UTC_TIMESTAMP(3) - INTERVAL 1 SECOND WHERE user_id = ?',
      [res.body.user.id],
    );
    expect((await client.post('/api/v1/auth/refresh')).status).toBe(401);
    expect((await client.get('/api/v1/auth/me')).status).toBe(401);
  });
});

describe('logout', () => {
  it('revokes the session, clears cookies and refuses the old refresh token', async () => {
    const { client, res } = await registered();
    const refresh = setCookie(res, 'nexops_refresh').value;
    const r = await client.post('/api/v1/auth/logout');
    expect(r.status).toBe(204);
    expect(setCookie(r, 'nexops_access').line).toMatch(EXPIRED_COOKIE);
    expect(setCookie(r, 'nexops_refresh').line).toMatch(EXPIRED_COOKIE);
    expect((await client.get('/api/v1/auth/me')).status).toBe(401);
    expect((await refreshWithToken(app, refresh)).status).toBe(401);
    expect(await auditActions(res.body.user.id)).toContain('auth.logout');
  });

  it('requires a session, and a CSRF token', async () => {
    expect((await (await browser(app)).post('/api/v1/auth/logout')).status).toBe(401);
    const { client } = await registered();
    const noToken = await client.agent
      .post('/api/v1/auth/logout')
      .set('Origin', TEST_ORIGIN)
      .send({});
    expect(noToken.status).toBe(403);
    expect((await client.get('/api/v1/auth/me')).status).toBe(200);
  });

  it('logout-all signs out every device', async () => {
    const { client, email } = await registered();
    const laptop = await browser(app);
    expect(
      (await laptop.post('/api/v1/auth/login', { email, password: STRONG_PASSWORD })).status,
    ).toBe(200);
    expect((await client.post('/api/v1/auth/logout-all')).status).toBe(204);
    expect((await client.get('/api/v1/auth/me')).status).toBe(401);
    expect((await laptop.get('/api/v1/auth/me')).status).toBe(401);
  });
});

describe('change password', () => {
  it('requires the correct current password', async () => {
    const { client } = await registered();
    const r = await client.post('/api/v1/auth/change-password', {
      currentPassword: 'not it at all',
      newPassword: NEW_PASSWORD,
    });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('INVALID_CURRENT_PASSWORD');
  });

  it('rejects reuse, weak passwords and unknown fields', async () => {
    const { client } = await registered();
    const change = (body) => client.post('/api/v1/auth/change-password', body);
    expect(
      (await change({ currentPassword: STRONG_PASSWORD, newPassword: STRONG_PASSWORD })).status,
    ).toBe(400);
    expect((await change({ currentPassword: STRONG_PASSWORD, newPassword: 'short' })).status).toBe(
      400,
    );
    expect(
      (await change({ currentPassword: STRONG_PASSWORD, newPassword: NEW_PASSWORD, userId: '1' }))
        .status,
    ).toBe(400);
  });

  it('changes the password, revokes other sessions and keeps this browser signed in', async () => {
    const { client, email, res } = await registered();
    const phone = await browser(app);
    await phone.post('/api/v1/auth/login', { email, password: STRONG_PASSWORD });

    const r = await client.post('/api/v1/auth/change-password', {
      currentPassword: STRONG_PASSWORD,
      newPassword: NEW_PASSWORD,
    });
    expect(r.status).toBe(200);
    expectNoSecrets(r);
    expect((await client.get('/api/v1/auth/me')).status).toBe(200);
    expect((await phone.get('/api/v1/auth/me')).status).toBe(401);

    const withOld = await (
      await browser(app)
    ).post('/api/v1/auth/login', { email, password: STRONG_PASSWORD });
    expect(withOld.status).toBe(401);
    const withNew = await (
      await browser(app)
    ).post('/api/v1/auth/login', { email, password: NEW_PASSWORD });
    expect(withNew.status).toBe(200);

    const [rows] = await pool.execute(
      'SELECT revoked_reason AS r FROM sessions WHERE user_id = ? AND revoked_at IS NOT NULL',
      [res.body.user.id],
    );
    expect(rows.map((x) => x.r)).toContain('password_change');
    expect(await auditActions(res.body.user.id)).toContain('auth.password_changed');
  });
});
