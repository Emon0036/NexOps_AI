import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../shared/errors.js';
import { hasCapability } from '../../shared/security/permissions.js';
import { insertAuditLog } from '../audit/audit.repository.js';
import { paidOrder, receivedAmount } from '../operations/reportRange.js';
import * as repo from './businesses.repository.js';

/** Upper bound for the business list; far above any real account, but never unbounded. */
export const MAX_LISTED_BUSINESSES = 200;

const notFound = () => new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');
const ownerProtected = () =>
  new AppError(
    409,
    'OWNER_PROTECTED',
    "The owner's role can't be changed or removed. Ownership transfer isn't available yet.",
  );

/**
 * @typedef {{ userId: string, email: string, requestId?: string }} Actor
 * @typedef {{ businessId: string, role: string }} Membership  Resolved server-side per request.
 */

/* ---------------- Businesses ---------------- */

/** @param {import('../../db/pool.js').PgPool} db @param {Actor} actor */
export async function listBusinesses(db, actor) {
  const rows = await repo.listBusinessesForUser(db, actor.userId, MAX_LISTED_BUSINESSES);
  return rows.map((row) => repo.toBusiness(row, row.role));
}

/**
 * Creates a business with the caller as its owner, in one transaction. The owner always comes
 * from the session; the body cannot name an owner, role or member.
 * @param {import('../../db/pool.js').PgPool} db @param {Actor} actor
 */
export async function createBusiness(db, actor, input) {
  const businessId = await withTransaction(db, async (conn) => {
    const id = await repo.insertBusiness(conn, input);
    await repo.insertMembership(conn, { businessId: id, userId: actor.userId, role: 'owner' });
    await insertAuditLog(conn, {
      action: 'business.created',
      resourceType: 'business',
      resourceId: id,
      businessId: id,
      actorUserId: actor.userId,
      requestId: actor.requestId,
    });
    return id;
  });
  return repo.toBusiness(await repo.findBusiness(db, businessId), 'owner');
}

/** @param {Membership} membership */
export async function getBusiness(db, membership) {
  const row = await repo.findBusiness(db, membership.businessId);
  if (!row) throw notFound();
  return repo.toBusiness(row, membership.role);
}

/** @param {Membership} membership @param {Actor} actor */
export async function updateBusiness(db, membership, actor, changes) {
  await withTransaction(db, async (conn) => {
    const fields = await repo.updateBusiness(conn, membership.businessId, changes);
    await insertAuditLog(conn, {
      action: 'business.updated',
      resourceType: 'business',
      resourceId: membership.businessId,
      businessId: membership.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { fields: fields.join(',') },
    });
  });
  return getBusiness(db, membership);
}

/**
 * Real, currently available figures for the dashboard. Module data (orders, products, inbox)
 * does not exist yet, so it is reported as unavailable rather than invented.
 * @param {Membership} membership
 */
export async function getOverview(db, membership) {
  const business = await getBusiness(db, membership);
  const counts = { activeMembers: await repo.countActiveMembers(db, membership.businessId) };
  if (hasCapability(membership.role, 'team.manage')) {
    counts.pendingInvitations = await repo.countPendingInvitations(db, membership.businessId);
  }
  if (hasCapability(membership.role, 'products.read')) {
    const [productCount] = await db.execute(
      'SELECT COUNT(*) AS count FROM products WHERE business_id=?',
      [membership.businessId],
    );
    counts.products = Number(productCount[0].count);
  }
  if (hasCapability(membership.role, 'customers.read')) {
    const [customerCount] = await db.execute(
      'SELECT COUNT(*) AS count FROM customers WHERE business_id=?',
      [membership.businessId],
    );
    counts.customers = Number(customerCount[0].count);
  }
  if (hasCapability(membership.role, 'orders.read')) {
    const [orderCount] = await db.execute(
      'SELECT COUNT(*) AS count FROM orders WHERE business_id=?',
      [membership.businessId],
    );
    counts.orders = Number(orderCount[0].count);
  }
  if (hasCapability(membership.role, 'finance.read')) {
    const [revenue] = await db.execute(
      `SELECT COALESCE(SUM(${receivedAmount}),0.00) AS total FROM orders o
        WHERE o.business_id=? AND ${paidOrder}`,
      [membership.businessId],
    );
    counts.revenue = revenue[0].total;
  }
  return {
    business: { id: business.id, name: business.name, role: business.role },
    counts,
    unavailable: ['inbox'],
  };
}

/* ---------------- Team ---------------- */

const toMember = (row) => ({
  userId: String(row.id),
  name: row.name,
  email: row.email,
  role: row.role,
  joinedAt: row.created_at.toISOString(),
});

const toInvitation = (row) => ({
  id: String(row.id),
  email: row.email,
  role: row.role,
  status: row.status,
  expiresAt: row.expires_at.toISOString(),
  createdAt: row.created_at.toISOString(),
});

/** @param {Membership} membership */
export async function listTeam(db, membership) {
  const members = (await repo.listActiveMembers(db, membership.businessId)).map(toMember);
  const invitations = hasCapability(membership.role, 'team.manage')
    ? (await repo.listPendingInvitations(db, membership.businessId)).map(toInvitation)
    : [];
  return { members, invitations };
}

/**
 * Records a pending invitation for an email. It takes effect only when a signed-in user with that
 * account email accepts it. The answer never says whether an account with that email exists.
 * @param {Membership} membership @param {Actor} actor
 * @param {{ email: string, role: 'manager'|'agent'|'viewer' }} input
 */
export async function inviteMember(db, membership, actor, input) {
  const { businessId } = membership;
  if (await repo.findActiveMemberByEmail(db, businessId, input.email)) {
    throw new AppError(409, 'ALREADY_MEMBER', 'This person is already a member of this business.');
  }
  const invitationId = await withTransaction(db, async (conn) => {
    await repo.expireStaleInvitations(conn, businessId, input.email);
    let id;
    try {
      id = await repo.insertInvitation(conn, { businessId, ...input, invitedBy: actor.userId });
    } catch (error) {
      if (error?.code === 'ER_DUP_ENTRY') {
        throw new AppError(
          409,
          'INVITATION_PENDING',
          'This email already has a pending invitation. Revoke it to send a new one.',
        );
      }
      throw error;
    }
    await insertAuditLog(conn, {
      action: 'member.invited',
      resourceType: 'invitation',
      resourceId: id,
      businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { role: input.role },
    });
    return id;
  });
  return toInvitation(await repo.findInvitation(db, businessId, invitationId));
}

/** @param {Membership} membership @param {Actor} actor */
export async function revokeInvitation(db, membership, actor, invitationId) {
  await withTransaction(db, async (conn) => {
    const revoked = await repo.revokeInvitation(conn, membership.businessId, invitationId);
    if (!revoked) throw notFound();
    await insertAuditLog(conn, {
      action: 'invitation.revoked',
      resourceType: 'invitation',
      resourceId: invitationId,
      businessId: membership.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
    });
  });
}

/**
 * Changes a member's role. The target must be an active member of THIS business (404 otherwise);
 * owners are protected, and nobody can be made owner.
 * @param {Membership} membership @param {Actor} actor
 */
export async function changeMemberRole(db, membership, actor, userId, role) {
  const { businessId } = membership;
  await withTransaction(db, async (conn) => {
    const target = await repo.lockMembership(conn, businessId, userId);
    if (!target || target.status !== 'active') throw notFound();
    if (target.role === 'owner') throw ownerProtected();
    if (target.role === role) return;
    await repo.setMembership(conn, { businessId, userId, role, status: 'active' });
    await insertAuditLog(conn, {
      action: 'member.role_changed',
      resourceType: 'member',
      resourceId: userId,
      businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { from: target.role, to: role },
    });
  });
  const member = (await repo.listActiveMembers(db, businessId)).find(
    (row) => String(row.id) === userId,
  );
  return toMember(member);
}

/**
 * Revokes a member's access. It applies on their very next request, because membership is checked
 * on every request. The owner cannot be removed.
 * @param {Membership} membership @param {Actor} actor
 */
export async function removeMember(db, membership, actor, userId) {
  const { businessId } = membership;
  await withTransaction(db, async (conn) => {
    const target = await repo.lockMembership(conn, businessId, userId);
    if (!target || target.status !== 'active') throw notFound();
    if (target.role === 'owner') throw ownerProtected();
    await repo.setMembership(conn, { businessId, userId, role: target.role, status: 'revoked' });
    await insertAuditLog(conn, {
      action: 'member.removed',
      resourceType: 'member',
      resourceId: userId,
      businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { role: target.role },
    });
  });
}

/* ---------------- The signed-in user's invitations ---------------- */

/** Invitations addressed to the caller's account email. No business IDs before acceptance. */
export async function listMyInvitations(db, actor) {
  const rows = await repo.listInvitationsForEmail(db, actor.email);
  return rows.map((row) => ({
    id: String(row.id),
    businessName: row.business_name,
    invitedBy: row.invited_by_name,
    role: row.role,
    expiresAt: row.expires_at.toISOString(),
    createdAt: row.created_at.toISOString(),
  }));
}

/**
 * Accepts an invitation addressed to the caller's own email. Anyone else's invitation, or one that
 * is closed or expired, is a 404. A revoked former member is re-activated with the invited role.
 * @param {Actor} actor
 */
export async function acceptInvitation(db, actor, invitationId) {
  return withTransaction(db, async (conn) => {
    const invitation = await repo.lockOpenInvitationForEmail(conn, invitationId, actor.email);
    if (!invitation) throw notFound();
    const businessId = String(invitation.business_id);
    const existing = await repo.lockMembership(conn, businessId, actor.userId);
    if (existing?.status === 'active') {
      throw new AppError(409, 'ALREADY_MEMBER', 'You are already a member of this business.');
    }
    if (existing) {
      await repo.setMembership(conn, {
        businessId,
        userId: actor.userId,
        role: invitation.role,
        status: 'active',
      });
    } else {
      await repo.insertMembership(conn, {
        businessId,
        userId: actor.userId,
        role: invitation.role,
      });
    }
    await repo.closeInvitation(conn, invitationId, {
      status: 'accepted',
      respondedBy: actor.userId,
    });
    await insertAuditLog(conn, {
      action: 'member.joined',
      resourceType: 'member',
      resourceId: actor.userId,
      businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { role: invitation.role, invitation: invitationId },
    });
    return { id: businessId, name: invitation.business_name, role: invitation.role };
  });
}

/** @param {Actor} actor */
export async function declineInvitation(db, actor, invitationId) {
  await withTransaction(db, async (conn) => {
    const invitation = await repo.lockOpenInvitationForEmail(conn, invitationId, actor.email);
    if (!invitation) throw notFound();
    await repo.closeInvitation(conn, invitationId, {
      status: 'declined',
      respondedBy: actor.userId,
    });
    await insertAuditLog(conn, {
      action: 'invitation.declined',
      resourceType: 'invitation',
      resourceId: invitationId,
      businessId: String(invitation.business_id),
      actorUserId: actor.userId,
      requestId: actor.requestId,
    });
  });
}
