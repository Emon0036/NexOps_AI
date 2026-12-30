import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { STRONG_PASSWORD, browser, buildDbApp } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

/**
 * Fixture business routes registered through the real registry and guards. Real business
 * endpoints arrive in Phase 04; these exercise the tenant guards now.
 */
function echo(req, res) {
  res.json({
    businessId: req.membership.businessId,
    role: req.membership.role,
    body: req.valid?.body ?? null,
  });
}
const fixtureRoutes = [
  {
    method: 'get',
    path: '/businesses/:businessId/probe',
    access: 'business',
    capability: 'business.read',
    handler: echo,
  },
  {
    method: 'get',
    path: '/businesses/:businessId/probe/team',
    access: 'business',
    capability: 'team.manage',
    handler: echo,
  },
  {
    method: 'get',
    path: '/businesses/:businessId/probe/inbox',
    access: 'business',
    capability: 'inbox.read',
    handler: echo,
  },
  {
    method: 'post',
    path: '/businesses/:businessId/probe/products',
    access: 'business',
    capability: 'products.write',
    schemas: { body: z.strictObject({ name: z.string().min(1).max(50) }) },
    handler: echo,
  },
];

let pool;
let app;
const users = {};
const biz = {};

async function signIn(email) {
  const client = await browser(app);
  const res = await client.post('/api/v1/auth/login', { email, password: STRONG_PASSWORD });
  expect(res.status).toBe(200);
  return client;
}

async function setMembership(businessId, userId, column, value) {
  const sql =
    column === 'role'
      ? 'UPDATE business_members SET role = ? WHERE business_id = ? AND user_id = ?'
      : 'UPDATE business_members SET status = ? WHERE business_id = ? AND user_id = ?';
  await pool.execute(sql, [value, businessId, userId]);
}

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  ({ app } = buildDbApp(pool, { extraRoutes: fixtureRoutes }));

  for (const name of ['ownerA', 'ownerB', 'viewer', 'agent', 'manager', 'revoked']) {
    const client = await browser(app);
    const email = uniqueEmail(name.toLowerCase());
    const res = await client.post('/api/v1/auth/register', {
      name,
      email,
      password: STRONG_PASSWORD,
    });
    users[name] = { id: res.body.user.id, email };
  }
  for (const [key, status] of [
    ['a', 'active'],
    ['b', 'active'],
    ['archived', 'archived'],
  ]) {
    const [r] = await pool.execute(
      'INSERT INTO businesses (name, status) VALUES (?, ?) RETURNING id',
      [`Shop ${key}`, status],
    );
    biz[key] = String(r.insertId);
  }
  const member = (b, u, role, status = 'active') =>
    pool.execute(
      'INSERT INTO business_members (business_id, user_id, role, status) VALUES (?, ?, ?, ?)',
      [b, u, role, status],
    );
  await member(biz.a, users.ownerA.id, 'owner');
  await member(biz.b, users.ownerB.id, 'owner');
  await member(biz.a, users.viewer.id, 'viewer');
  await member(biz.a, users.agent.id, 'agent');
  await member(biz.a, users.manager.id, 'manager');
  await member(biz.a, users.revoked.id, 'manager', 'revoked');
  await member(biz.archived, users.ownerA.id, 'owner');
});
// Fresh app (and rate-limit counters) per test; the seeded database is shared.
beforeEach(() => {
  ({ app } = buildDbApp(pool, { extraRoutes: fixtureRoutes }));
});
afterAll(async () => {
  if (!pool) return;
  await resetTestDatabase(pool);
  await pool.end();
});

describe('tenant guards (fixture routes)', () => {
  it('answers 401 without a session, before revealing anything about the business', async () => {
    expect((await request(app).get(`/api/v1/businesses/${biz.a}/probe`)).status).toBe(401);
    expect((await request(app).get('/api/v1/businesses/999999/probe')).status).toBe(401);
  });

  it('lets a member in with the role loaded from Postgres', async () => {
    const owner = await signIn(users.ownerA.email);
    const res = await owner.get(`/api/v1/businesses/${biz.a}/probe`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ businessId: biz.a, role: 'owner' });
  });

  it('returns 404 for another tenant, a revoked membership, an archived business and bad IDs', async () => {
    const owner = await signIn(users.ownerA.email);
    const revoked = await signIn(users.revoked.email);
    expect((await owner.get(`/api/v1/businesses/${biz.b}/probe`)).status).toBe(404);
    expect((await revoked.get(`/api/v1/businesses/${biz.a}/probe`)).status).toBe(404);
    expect((await owner.get(`/api/v1/businesses/${biz.archived}/probe`)).status).toBe(404);
    for (const id of ['999999999', '0', 'abc', '1 OR 1=1', '-1', '1.5']) {
      const res = await owner.get(`/api/v1/businesses/${encodeURIComponent(id)}/probe`);
      expect(res.status, id).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    }
  });

  it('enforces capabilities per role with 403', async () => {
    const clients = {
      viewer: await signIn(users.viewer.email),
      agent: await signIn(users.agent.email),
      manager: await signIn(users.manager.email),
      owner: await signIn(users.ownerA.email),
    };
    const status = async (who, path) =>
      (await clients[who].get(`/api/v1/businesses/${biz.a}${path}`)).status;

    expect(await status('viewer', '/probe')).toBe(200);
    expect(await status('viewer', '/probe/inbox')).toBe(403);
    expect(await status('viewer', '/probe/team')).toBe(403);
    expect(await status('agent', '/probe/inbox')).toBe(200);
    expect(await status('agent', '/probe/team')).toBe(403);
    expect(await status('manager', '/probe/team')).toBe(403);
    expect(await status('owner', '/probe/team')).toBe(200);
  });

  it('never trusts business, role or user IDs from the body', async () => {
    const agent = await signIn(users.agent.email);
    const manager = await signIn(users.manager.email);
    const path = `/api/v1/businesses/${biz.a}/probe/products`;

    expect((await agent.post(path, { name: 'Tee' })).status).toBe(403);
    const claimed = await manager.post(path, {
      name: 'Tee',
      role: 'owner',
      business_id: biz.b,
      user_id: users.ownerB.id,
    });
    expect(claimed.status).toBe(400);
    expect(claimed.body.error.code).toBe('VALIDATION_FAILED');

    const ok = await manager.post(path, { name: 'Tee' });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ businessId: biz.a, role: 'manager', body: { name: 'Tee' } });
  });

  it('applies a membership revocation on the very next request', async () => {
    const manager = await signIn(users.manager.email);
    expect((await manager.get(`/api/v1/businesses/${biz.a}/probe`)).status).toBe(200);
    await setMembership(biz.a, users.manager.id, 'status', 'revoked');
    try {
      expect((await manager.get(`/api/v1/businesses/${biz.a}/probe`)).status).toBe(404);
    } finally {
      await setMembership(biz.a, users.manager.id, 'status', 'active');
    }
  });

  it('applies a role downgrade on the very next request', async () => {
    const owner = await signIn(users.ownerA.email);
    await setMembership(biz.a, users.ownerA.id, 'role', 'viewer');
    try {
      expect((await owner.get(`/api/v1/businesses/${biz.a}/probe/team`)).status).toBe(403);
    } finally {
      await setMembership(biz.a, users.ownerA.id, 'role', 'owner');
    }
  });
});
