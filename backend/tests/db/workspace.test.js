import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { STRONG_PASSWORD, browser, buildDbApp } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

/**
 * Phase 04 workspace and tenant isolation against real Postgres.
 * Fixtures (built through the API): owner A owns A1 and A2, owner B owns B1; A1 has a manager,
 * an agent and a viewer who joined by accepting invitations, plus a member who was removed.
 */

let pool;
let app;
const users = {};
const biz = {};

const api = (path) => `/api/v1${path}`;

async function register(name) {
  // A fresh app per registration keeps the real per-IP register limit untouched.
  const { app: fresh } = buildDbApp(pool);
  const client = await browser(fresh);
  const email = uniqueEmail(name.toLowerCase());
  const res = await client.post(api('/auth/register'), { name, email, password: STRONG_PASSWORD });
  expect(res.status).toBe(201);
  users[name] = { id: res.body.user.id, email };
}

async function signIn(name, target = app) {
  const client = await browser(target);
  const res = await client.post(api('/auth/login'), {
    email: users[name].email,
    password: STRONG_PASSWORD,
  });
  expect(res.status).toBe(200);
  return client;
}

async function createBusiness(client, name) {
  const res = await client.post(api('/businesses'), { name, category: 'General store' });
  expect(res.status).toBe(201);
  return res.body.business.id;
}

/** Owner invites, the invitee accepts: the only way to join a business. */
async function join(owner, businessId, name, role) {
  const invited = await owner.post(api(`/businesses/${businessId}/members`), {
    email: users[name].email,
    role,
  });
  expect(invited.status).toBe(201);
  const invitee = await signIn(name);
  const accepted = await invitee.post(api(`/invitations/${invited.body.invitation.id}/accept`));
  expect(accepted.status).toBe(200);
  return invited.body.invitation.id;
}

async function auditActions(businessId) {
  const [rows] = await pool.execute(
    'SELECT action, resource_id, safe_metadata FROM audit_logs WHERE business_id = ? ORDER BY id',
    [businessId],
  );
  return rows;
}

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  ({ app } = buildDbApp(pool));
  for (const name of ['ownerA', 'ownerB', 'manager', 'agent', 'viewer', 'removed', 'outsider']) {
    await register(name);
  }
  const ownerA = await signIn('ownerA');
  const ownerB = await signIn('ownerB');
  biz.a1 = await createBusiness(ownerA, 'A1 Fashion');
  biz.a2 = await createBusiness(ownerA, 'A2 Gadgets');
  biz.b1 = await createBusiness(ownerB, 'B1 Grocery');
  await join(ownerA, biz.a1, 'manager', 'manager');
  await join(ownerA, biz.a1, 'agent', 'agent');
  await join(ownerA, biz.a1, 'viewer', 'viewer');
  await join(ownerA, biz.a1, 'removed', 'agent');
  expect(
    (await ownerA.delete(api(`/businesses/${biz.a1}/members/${users.removed.id}`))).status,
  ).toBe(204);
}, 60_000);

// Fresh app (and rate-limit counters) per test; the database is shared.
beforeEach(() => {
  ({ app } = buildDbApp(pool));
});

afterAll(async () => {
  if (!pool) return;
  await resetTestDatabase(pool);
  await pool.end();
});

describe('creating and listing businesses', () => {
  it('requires a session for every workspace route', async () => {
    for (const path of [
      '/businesses',
      `/businesses/${biz.a1}`,
      `/businesses/${biz.a1}/overview`,
      `/businesses/${biz.a1}/members`,
      '/invitations',
    ]) {
      expect((await request(app).get(api(path))).status).toBe(401);
    }
  });

  it('makes the creator the owner in one transaction and persists the profile', async () => {
    const owner = await signIn('ownerB');
    const res = await owner.post(api('/businesses'), {
      name: '  Bazar  ',
      category: 'Food & Grocery',
      description: 'Line one\nLine two',
      contactEmail: ' Shop@Example.COM ',
      phone: '+880 1711-000000',
    });
    expect(res.status).toBe(201);
    expect(res.body.business).toMatchObject({
      name: 'Bazar',
      category: 'Food & Grocery',
      currency: 'BDT',
      contactEmail: 'shop@example.com',
      role: 'owner',
    });
    const id = res.body.business.id;
    const [members] = await pool.execute(
      'SELECT user_id, role, status FROM business_members WHERE business_id = ?',
      [id],
    );
    expect(members).toEqual([{ user_id: users.ownerB.id, role: 'owner', status: 'active' }]);
    expect((await auditActions(id)).map((r) => r.action)).toEqual(['business.created']);
    // Still there for a brand-new app instance (a "reload").
    const again = await (
      await signIn('ownerB', buildDbApp(pool).app)
    ).get(api(`/businesses/${id}`));
    expect(again.body.business.name).toBe('Bazar');
  });

  it('rejects client-supplied owner, role, status, IDs and currency and creates nothing', async () => {
    const owner = await signIn('ownerA');
    const [[{ n: before }]] = await pool.query('SELECT COUNT(*) AS n FROM businesses');
    for (const extra of [
      { role: 'viewer' },
      { ownerId: users.ownerB.id },
      { owner_user_id: users.ownerB.id },
      { status: 'archived' },
      { id: '1' },
      { businessId: biz.b1 },
      { currency: 'USD' },
      { members: [{ userId: users.outsider.id, role: 'owner' }] },
    ]) {
      const res = await owner.post(api('/businesses'), { name: 'Sneaky', ...extra });
      expect(res.status, JSON.stringify(extra)).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    }
    for (const body of [{}, { name: '   ' }, { name: 'x'.repeat(121) }, { name: 'Bad\u0000' }]) {
      expect((await owner.post(api('/businesses'), body)).status).toBe(400);
    }
    const [[{ n: after }]] = await pool.query('SELECT COUNT(*) AS n FROM businesses');
    expect(after).toBe(before);
  });

  it('lists only active memberships, each with its own role', async () => {
    const names = async (who) =>
      (await (await signIn(who)).get(api('/businesses'))).body.businesses.map(
        (b) => `${b.name}:${b.role}`,
      );
    expect(await names('ownerA')).toEqual(['A1 Fashion:owner', 'A2 Gadgets:owner']);
    expect(await names('agent')).toEqual(['A1 Fashion:agent']);
    expect(await names('removed')).toEqual([]);
    expect(await names('outsider')).toEqual([]);
    expect(await names('ownerB')).not.toContain('A1 Fashion:owner');
  });

  it('keeps records of two businesses of one owner independent', async () => {
    const owner = await signIn('ownerA');
    await owner.patch(api(`/businesses/${biz.a2}`), { description: 'Only in A2' });
    expect((await owner.get(api(`/businesses/${biz.a1}`))).body.business.description).not.toBe(
      'Only in A2',
    );
    expect((await owner.get(api(`/businesses/${biz.a2}/overview`))).body.counts.activeMembers).toBe(
      1,
    );
    expect((await owner.get(api(`/businesses/${biz.a1}/overview`))).body.counts.activeMembers).toBe(
      4,
    );
  });

  it('limits business creation per user', async () => {
    const { app: fresh } = buildDbApp(pool);
    const client = await signIn('outsider', fresh);
    for (let i = 0; i < 20; i += 1) {
      expect((await client.post(api('/businesses'), { name: `Bulk ${i}` })).status).toBe(201);
    }
    const blocked = await client.post(api('/businesses'), { name: 'One too many' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('tenant isolation on business routes', () => {
  it('answers 404 for another tenant, a removed member, unknown and malformed IDs', async () => {
    const ownerA = await signIn('ownerA');
    const removed = await signIn('removed');
    for (const path of ['', '/overview', '/members']) {
      expect((await ownerA.get(api(`/businesses/${biz.b1}${path}`))).status).toBe(404);
      expect((await removed.get(api(`/businesses/${biz.a1}${path}`))).status).toBe(404);
    }
    for (const id of ['999999999', '0', 'abc', '1e3', '-1', '01']) {
      expect((await ownerA.get(api(`/businesses/${id}`))).status).toBe(404);
    }
    const write = await ownerA.patch(api(`/businesses/${biz.b1}`), { name: 'Taken over' });
    expect(write.status).toBe(404);
    const [[row]] = await pool.execute('SELECT name FROM businesses WHERE id = ?', [biz.b1]);
    expect(row.name).toBe('B1 Grocery');
  });

  it('does not let a body business ID redirect a request to another tenant', async () => {
    const ownerA = await signIn('ownerA');
    const res = await ownerA.patch(api(`/businesses/${biz.a1}`), {
      name: 'A1 Fashion',
      businessId: biz.b1,
    });
    expect(res.status).toBe(400);
    expect(res.body.error.details.issues[0].fields).toEqual(['businessId']);
  });

  it('shows each tenant only its own overview figures', async () => {
    const ownerB = await signIn('ownerB');
    const overview = (await ownerB.get(api(`/businesses/${biz.b1}/overview`))).body;
    expect(overview.business).toEqual({ id: biz.b1, name: 'B1 Grocery', role: 'owner' });
    expect(overview.counts).toEqual({
      activeMembers: 1,
      pendingInvitations: 0,
      products: 0,
      customers: 0,
      orders: 0,
      revenue: '0.00',
    });
    expect(overview.unavailable).toEqual(['inbox']);
  });
});

describe('role capabilities', () => {
  it('lets only the owner edit the business profile', async () => {
    for (const who of ['manager', 'agent', 'viewer']) {
      const res = await (await signIn(who)).patch(api(`/businesses/${biz.a1}`), { name: 'Mine' });
      expect(res.status, who).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
    const owner = await signIn('ownerA');
    const res = await owner.patch(api(`/businesses/${biz.a1}`), {
      phone: '01711000000',
      category: null,
    });
    expect(res.status).toBe(200);
    expect(res.body.business).toMatchObject({ phone: '01711000000', category: null });
    const updates = (await auditActions(biz.a1)).filter((r) => r.action === 'business.updated');
    expect(updates.at(-1).safe_metadata).toEqual({ fields: 'category,phone' });
  });

  it('rejects invalid profile updates', async () => {
    const owner = await signIn('ownerA');
    for (const body of [
      {},
      { name: '' },
      { phone: 'call me' },
      { contactEmail: 'not-an-email' },
      { description: 'x'.repeat(1001) },
      { role: 'owner' },
      { status: 'archived' },
    ]) {
      expect(
        (await owner.patch(api(`/businesses/${biz.a1}`), body)).status,
        JSON.stringify(body),
      ).toBe(400);
    }
  });

  it('lets every role read the overview, but only team managers see invitations', async () => {
    const counts = async (who) =>
      (await (await signIn(who)).get(api(`/businesses/${biz.a1}/overview`))).body.counts;
    expect(await counts('viewer')).toEqual({ activeMembers: 4 });
    expect(await counts('agent')).toEqual({
      activeMembers: 4,
      products: 0,
      customers: 0,
      orders: 0,
    });
    expect(await counts('manager')).toEqual({
      activeMembers: 4,
      products: 0,
      customers: 0,
      orders: 0,
      revenue: '0.00',
    });
    expect(await counts('ownerA')).toEqual({
      activeMembers: 4,
      pendingInvitations: 0,
      products: 0,
      customers: 0,
      orders: 0,
      revenue: '0.00',
    });
  });

  it('shows the team to owners and managers only, and invitations to the owner only', async () => {
    const owner = await (await signIn('ownerA')).get(api(`/businesses/${biz.a1}/members`));
    expect(owner.status).toBe(200);
    expect(owner.body.members.map((m) => m.role)).toEqual(['owner', 'manager', 'agent', 'viewer']);
    expect(owner.body.members.map((m) => m.userId)).not.toContain(users.removed.id);
    expect(owner.body.members[0]).toEqual({
      userId: users.ownerA.id,
      name: 'ownerA',
      email: users.ownerA.email,
      role: 'owner',
      joinedAt: expect.any(String),
    });
    const manager = await (await signIn('manager')).get(api(`/businesses/${biz.a1}/members`));
    expect(manager.status).toBe(200);
    expect(manager.body.invitations).toEqual([]);
    for (const who of ['agent', 'viewer']) {
      const res = await (await signIn(who)).get(api(`/businesses/${biz.a1}/members`));
      expect(res.status, who).toBe(403);
    }
  });

  it('refuses every team change from non-owners', async () => {
    for (const who of ['manager', 'agent', 'viewer']) {
      const client = await signIn(who);
      const base = `/businesses/${biz.a1}`;
      expect(
        (await client.post(api(`${base}/members`), { email: 'x@example.com', role: 'viewer' }))
          .status,
      ).toBe(403);
      expect(
        (await client.patch(api(`${base}/members/${users.viewer.id}`), { role: 'manager' })).status,
      ).toBe(403);
      expect((await client.delete(api(`${base}/members/${users.viewer.id}`))).status).toBe(403);
    }
    // Nobody can raise their own role either.
    const manager = await signIn('manager');
    const self = await manager.patch(api(`/businesses/${biz.a1}/members/${users.manager.id}`), {
      role: 'manager',
    });
    expect(self.status).toBe(403);
  });
});

describe('invitations', () => {
  it('records a pending invitation without revealing whether the account exists', async () => {
    const owner = await signIn('ownerA');
    const existing = await owner.post(api(`/businesses/${biz.a2}/members`), {
      email: users.outsider.email,
      role: 'agent',
    });
    const unknown = await owner.post(api(`/businesses/${biz.a2}/members`), {
      email: uniqueEmail('nobody'),
      role: 'agent',
    });
    expect(existing.status).toBe(201);
    expect(unknown.status).toBe(201);
    expect(Object.keys(existing.body.invitation).sort()).toEqual(
      Object.keys(unknown.body.invitation).sort(),
    );
    expect(existing.body.invitation).toMatchObject({ role: 'agent', status: 'pending' });
    // Nothing is attached until the invitee accepts.
    const [rows] = await pool.execute(
      'SELECT 1 FROM business_members WHERE business_id = ? AND user_id = ?',
      [biz.a2, users.outsider.id],
    );
    expect(rows).toEqual([]);
    // Clean up for later tests.
    for (const res of [existing, unknown]) {
      const id = res.body.invitation.id;
      expect((await owner.delete(api(`/businesses/${biz.a2}/invitations/${id}`))).status).toBe(204);
    }
  });

  it('rejects owner role, unknown fields, duplicates and existing members', async () => {
    const owner = await signIn('ownerA');
    const path = api(`/businesses/${biz.a2}/members`);
    const email = uniqueEmail('dupe');
    for (const body of [
      { email, role: 'owner' },
      { email, role: 'admin' },
      { email, role: 'viewer', userId: users.outsider.id },
      { email, role: 'viewer', status: 'active' },
      { email: 'nope', role: 'viewer' },
    ]) {
      expect((await owner.post(path, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await owner.post(path, { email, role: 'viewer' })).status).toBe(201);
    const dupe = await owner.post(path, { email: email.toUpperCase(), role: 'agent' });
    expect(dupe.status).toBe(409);
    expect(dupe.body.error.code).toBe('INVITATION_PENDING');
    const self = await owner.post(api(`/businesses/${biz.a1}/members`), {
      email: users.agent.email,
      role: 'viewer',
    });
    expect(self.status).toBe(409);
    expect(self.body.error.code).toBe('ALREADY_MEMBER');
  });

  it('can only be seen and answered by the account with the invited email', async () => {
    const owner = await signIn('ownerB');
    const invited = await owner.post(api(`/businesses/${biz.b1}/members`), {
      email: users.viewer.email,
      role: 'viewer',
    });
    const id = invited.body.invitation.id;

    const outsider = await signIn('outsider');
    expect((await outsider.get(api('/invitations'))).body.invitations).toEqual([]);
    expect((await outsider.post(api(`/invitations/${id}/accept`))).status).toBe(404);
    expect((await outsider.post(api(`/invitations/${id}/decline`))).status).toBe(404);

    const viewer = await signIn('viewer');
    const mine = (await viewer.get(api('/invitations'))).body.invitations;
    expect(mine).toEqual([
      {
        id,
        businessName: 'B1 Grocery',
        invitedBy: 'ownerB',
        role: 'viewer',
        expiresAt: expect.any(String),
        createdAt: expect.any(String),
      },
    ]);
    expect(JSON.stringify(mine)).not.toContain(biz.b1 === id ? '__' : `"${biz.b1}"`);

    const accepted = await viewer.post(api(`/invitations/${id}/accept`));
    expect(accepted.status).toBe(200);
    expect(accepted.body.business).toEqual({ id: biz.b1, name: 'B1 Grocery', role: 'viewer' });
    expect((await viewer.post(api(`/invitations/${id}/accept`))).status).toBe(404);
    // The same user now holds different roles in different businesses.
    const roles = (await viewer.get(api('/businesses'))).body.businesses.map(
      (b) => `${b.name}:${b.role}`,
    );
    expect(roles).toEqual(['A1 Fashion:viewer', 'B1 Grocery:viewer']);
    const actions = (await auditActions(biz.b1)).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['member.invited', 'member.joined']));
    // Audit metadata never stores the invited email.
    const audit = JSON.stringify(await auditActions(biz.b1));
    expect(audit).not.toContain(users.viewer.email);
    // Leave B1 again for later tests.
    expect(
      (await owner.delete(api(`/businesses/${biz.b1}/members/${users.viewer.id}`))).status,
    ).toBe(204);
  });

  it('can be declined, and expired invitations cannot be accepted', async () => {
    const owner = await signIn('ownerA');
    const outsider = await signIn('outsider');
    const one = await owner.post(api(`/businesses/${biz.a2}/members`), {
      email: users.outsider.email,
      role: 'viewer',
    });
    expect(
      (await outsider.post(api(`/invitations/${one.body.invitation.id}/decline`))).status,
    ).toBe(204);
    expect((await outsider.post(api(`/invitations/${one.body.invitation.id}/accept`))).status).toBe(
      404,
    );

    const two = await owner.post(api(`/businesses/${biz.a2}/members`), {
      email: users.outsider.email,
      role: 'viewer',
    });
    await pool.execute(
      "UPDATE business_invitations SET expires_at = clock_timestamp() - INTERVAL '1 second' WHERE id = ?",
      [two.body.invitation.id],
    );
    expect((await outsider.get(api('/invitations'))).body.invitations).toEqual([]);
    expect((await outsider.post(api(`/invitations/${two.body.invitation.id}/accept`))).status).toBe(
      404,
    );
    // An expired invitation no longer blocks a new one.
    const three = await owner.post(api(`/businesses/${biz.a2}/members`), {
      email: users.outsider.email,
      role: 'viewer',
    });
    expect(three.status).toBe(201);
    await owner.delete(api(`/businesses/${biz.a2}/invitations/${three.body.invitation.id}`));
  });

  it('cannot be revoked through another tenant (nested ID swap)', async () => {
    const ownerA = await signIn('ownerA');
    const ownerB = await signIn('ownerB');
    const invited = await ownerA.post(api(`/businesses/${biz.a2}/members`), {
      email: uniqueEmail('swap'),
      role: 'agent',
    });
    const id = invited.body.invitation.id;
    expect((await ownerB.delete(api(`/businesses/${biz.b1}/invitations/${id}`))).status).toBe(404);
    expect((await ownerB.delete(api(`/businesses/${biz.a2}/invitations/${id}`))).status).toBe(404);
    expect((await ownerA.delete(api(`/businesses/${biz.a1}/invitations/${id}`))).status).toBe(404);
    const [[row]] = await pool.execute('SELECT status FROM business_invitations WHERE id = ?', [
      id,
    ]);
    expect(row.status).toBe('pending');
    expect((await ownerA.delete(api(`/businesses/${biz.a2}/invitations/${id}`))).status).toBe(204);
  });
});

describe('member management', () => {
  it('changes a role, applied on the member’s very next request', async () => {
    const owner = await signIn('ownerA');
    const manager = await signIn('manager');
    expect((await manager.get(api(`/businesses/${biz.a1}/members`))).status).toBe(200);

    const res = await owner.patch(api(`/businesses/${biz.a1}/members/${users.manager.id}`), {
      role: 'agent',
    });
    expect(res.status).toBe(200);
    expect(res.body.member).toMatchObject({ userId: users.manager.id, role: 'agent' });
    expect((await manager.get(api(`/businesses/${biz.a1}/members`))).status).toBe(403);
    const changed = (await auditActions(biz.a1)).filter((r) => r.action === 'member.role_changed');
    expect(changed.at(-1)).toMatchObject({
      resource_id: users.manager.id,
      safe_metadata: { from: 'manager', to: 'agent' },
    });

    await owner.patch(api(`/businesses/${biz.a1}/members/${users.manager.id}`), {
      role: 'manager',
    });
    expect((await manager.get(api(`/businesses/${biz.a1}/members`))).status).toBe(200);
  });

  it('never grants or touches the owner role', async () => {
    const owner = await signIn('ownerA');
    const base = `/businesses/${biz.a1}/members`;
    expect((await owner.patch(api(`${base}/${users.manager.id}`), { role: 'owner' })).status).toBe(
      400,
    );
    const demote = await owner.patch(api(`${base}/${users.ownerA.id}`), { role: 'viewer' });
    expect(demote.status).toBe(409);
    expect(demote.body.error.code).toBe('OWNER_PROTECTED');
    const remove = await owner.delete(api(`${base}/${users.ownerA.id}`));
    expect(remove.status).toBe(409);
    const [[row]] = await pool.execute(
      'SELECT role, status FROM business_members WHERE business_id = ? AND user_id = ?',
      [biz.a1, users.ownerA.id],
    );
    expect(row).toEqual({ role: 'owner', status: 'active' });
  });

  it('answers 404 for members of other businesses (nested ID swap)', async () => {
    const ownerA = await signIn('ownerA');
    const ownerB = await signIn('ownerB');
    // ownerB is not a member of A1; A1's agent is not a member of B1.
    expect(
      (
        await ownerA.patch(api(`/businesses/${biz.a1}/members/${users.ownerB.id}`), {
          role: 'agent',
        })
      ).status,
    ).toBe(404);
    expect(
      (await ownerB.delete(api(`/businesses/${biz.b1}/members/${users.agent.id}`))).status,
    ).toBe(404);
    expect(
      (await ownerB.delete(api(`/businesses/${biz.a1}/members/${users.agent.id}`))).status,
    ).toBe(404);
    expect(
      (await ownerA.delete(api(`/businesses/${biz.a1}/members/${users.removed.id}`))).status,
    ).toBe(404);
    expect((await ownerA.delete(api(`/businesses/${biz.a1}/members/abc`))).status).toBe(400);
    const [[row]] = await pool.execute(
      'SELECT status FROM business_members WHERE business_id = ? AND user_id = ?',
      [biz.a1, users.agent.id],
    );
    expect(row.status).toBe('active');
  });

  it('revokes access immediately and lets a re-invited member come back', async () => {
    const owner = await signIn('ownerA');
    const agent = await signIn('agent');
    expect((await agent.get(api(`/businesses/${biz.a1}/overview`))).status).toBe(200);

    expect(
      (await owner.delete(api(`/businesses/${biz.a1}/members/${users.agent.id}`))).status,
    ).toBe(204);
    expect((await agent.get(api(`/businesses/${biz.a1}/overview`))).status).toBe(404);
    expect((await agent.get(api('/businesses'))).body.businesses).toEqual([]);
    expect((await auditActions(biz.a1)).map((r) => r.action)).toContain('member.removed');

    await join(owner, biz.a1, 'agent', 'viewer');
    const back = (await agent.get(api('/businesses'))).body.businesses;
    expect(back.map((b) => `${b.name}:${b.role}`)).toEqual(['A1 Fashion:viewer']);
    await owner.patch(api(`/businesses/${biz.a1}/members/${users.agent.id}`), { role: 'agent' });
  });

  it('keeps memberships unique per business and user', async () => {
    await expect(
      pool.execute('INSERT INTO business_members (business_id, user_id, role) VALUES (?, ?, ?)', [
        biz.a1,
        users.agent.id,
        'viewer',
      ]),
    ).rejects.toMatchObject({ code: 'ER_DUP_ENTRY' });
  });

  it('gives one of two simultaneous accepts the membership and the other a 404', async () => {
    const owner = await signIn('ownerA');
    const invited = await owner.post(api(`/businesses/${biz.a2}/members`), {
      email: users.outsider.email,
      role: 'agent',
    });
    const id = invited.body.invitation.id;
    const [tabOne, tabTwo] = [await signIn('outsider'), await signIn('outsider')];
    const results = await Promise.all([
      tabOne.post(api(`/invitations/${id}/accept`)),
      tabTwo.post(api(`/invitations/${id}/accept`)),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 404]);
    const [rows] = await pool.execute(
      "SELECT role FROM business_members WHERE business_id = ? AND user_id = ? AND status = 'active'",
      [biz.a2, users.outsider.id],
    );
    expect(rows).toEqual([{ role: 'agent' }]);
  });
});

describe('business_invitations constraints', () => {
  const insert = (email, status = 'pending') =>
    pool.execute(
      `INSERT INTO business_invitations (business_id, email, role, status, invited_by_user_id, expires_at)
       VALUES (?, ?, 'viewer', ?, ?, clock_timestamp() + INTERVAL '1 day')`,
      [biz.b1, email, status, users.ownerB.id],
    );

  it('allows one pending invitation per email and business, but any number of closed ones', async () => {
    const email = uniqueEmail('constraint');
    await insert(email);
    await expect(insert(email)).rejects.toMatchObject({ code: 'ER_DUP_ENTRY' });
    await insert(email, 'revoked');
    await insert(email, 'revoked');
    await insert(email, 'expired');
  });

  it('stores only normalized emails and rejects owner invitations', async () => {
    await expect(insert('Mixed@Example.com')).rejects.toMatchObject({
      code: 'ER_CHECK_CONSTRAINT_VIOLATED',
    });
    await expect(
      pool.execute(
        `INSERT INTO business_invitations (business_id, email, role, invited_by_user_id, expires_at)
         VALUES (?, ?, 'owner', ?, clock_timestamp())`,
        [biz.b1, uniqueEmail('owner'), users.ownerB.id],
      ),
    ).rejects.toBeTruthy();
  });

  it('requires a responder exactly for accepted and declined invitations', async () => {
    await expect(insert(uniqueEmail('accepted'), 'accepted')).rejects.toMatchObject({
      code: 'ER_CHECK_CONSTRAINT_VIOLATED',
    });
  });
});
