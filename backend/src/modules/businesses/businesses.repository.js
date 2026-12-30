/**
 * SQL for businesses, memberships and invitations. Every tenant query is scoped by the business
 * ID resolved from the route (never from the body), and all values are bound parameters.
 */

const BUSINESS_COLUMNS = `b.id, b.name, b.category, b.currency, b.description,
  b.contact_email, b.phone, b.created_at, b.updated_at`;

/** Maps a row to the API shape. */
export function toBusiness(row, role) {
  return {
    id: String(row.id),
    name: row.name,
    category: row.category,
    currency: row.currency,
    description: row.description,
    contactEmail: row.contact_email,
    phone: row.phone,
    role,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

/** Active businesses where the user is an active member, with their role in each. */
export async function listBusinessesForUser(db, userId, limit) {
  const [rows] = await db.execute(
    `SELECT ${BUSINESS_COLUMNS}, m.role
       FROM business_members m
       JOIN businesses b ON b.id = m.business_id
      WHERE m.user_id = ? AND m.status = 'active' AND b.status = 'active'
      ORDER BY b.name, b.id
      LIMIT ${Number(limit)}`,
    [userId],
  );
  return rows;
}

export async function findBusiness(db, businessId) {
  const [rows] = await db.execute(
    `SELECT ${BUSINESS_COLUMNS} FROM businesses b WHERE b.id = ? AND b.status = 'active'`,
    [businessId],
  );
  return rows[0] ?? null;
}

export async function insertBusiness(conn, business) {
  const [result] = await conn.execute(
    `INSERT INTO businesses (name, category, description, contact_email, phone)
     VALUES (?, ?, ?, ?, ?) RETURNING id`,
    [
      business.name,
      business.category ?? null,
      business.description ?? null,
      business.contactEmail ?? null,
      business.phone ?? null,
    ],
  );
  return String(result.insertId);
}

const UPDATABLE = {
  name: 'name',
  category: 'category',
  description: 'description',
  contactEmail: 'contact_email',
  phone: 'phone',
};

/** Updates only allowlisted columns. Returns the list of changed field names. */
export async function updateBusiness(conn, businessId, changes) {
  const fields = Object.keys(changes).filter((key) => Object.hasOwn(UPDATABLE, key));
  if (fields.length === 0) return [];
  await conn.execute(
    `UPDATE businesses SET ${fields.map((key) => `${UPDATABLE[key]} = ?`).join(', ')}
      WHERE id = ? AND status = 'active'`,
    [...fields.map((key) => changes[key]), businessId],
  );
  return fields;
}

export async function countActiveMembers(db, businessId) {
  const [rows] = await db.execute(
    `SELECT COUNT(*) AS count FROM business_members WHERE business_id = ? AND status = 'active'`,
    [businessId],
  );
  return Number(rows[0].count);
}

/* ---------------- Memberships ---------------- */

export async function insertMembership(conn, { businessId, userId, role }) {
  await conn.execute(`INSERT INTO business_members (business_id, user_id, role) VALUES (?, ?, ?)`, [
    businessId,
    userId,
    role,
  ]);
}

export async function listActiveMembers(db, businessId) {
  const [rows] = await db.execute(
    `SELECT u.id, u.name, u.email, m.role, m.created_at
       FROM business_members m
       JOIN users u ON u.id = m.user_id
      WHERE m.business_id = ? AND m.status = 'active'
      ORDER BY array_position(ARRAY['owner', 'manager', 'agent', 'viewer'], m.role), u.name, u.id
      LIMIT 500`,
    [businessId],
  );
  return rows;
}

/** Locks one membership row of this business (any status). */
export async function lockMembership(conn, businessId, userId) {
  const [rows] = await conn.execute(
    `SELECT business_id, user_id, role, status FROM business_members
      WHERE business_id = ? AND user_id = ? FOR UPDATE`,
    [businessId, userId],
  );
  return rows[0] ?? null;
}

export async function setMembership(conn, { businessId, userId, role, status }) {
  await conn.execute(
    `UPDATE business_members SET role = ?, status = ? WHERE business_id = ? AND user_id = ?`,
    [role, status, businessId, userId],
  );
}

export async function findActiveMemberByEmail(db, businessId, email) {
  const [rows] = await db.execute(
    `SELECT u.id FROM business_members m JOIN users u ON u.id = m.user_id
      WHERE m.business_id = ? AND u.email = ? AND m.status = 'active'`,
    [businessId, email],
  );
  return rows[0] ?? null;
}

/* ---------------- Invitations ---------------- */

const INVITATION_DAYS = 7;

/** Marks this business's pending invitations for an email as expired once past their date. */
export async function expireStaleInvitations(conn, businessId, email) {
  await conn.execute(
    `UPDATE business_invitations SET status = 'expired'
      WHERE business_id = ? AND email = ? AND status = 'pending' AND expires_at <= clock_timestamp()`,
    [businessId, email],
  );
}

export async function insertInvitation(conn, { businessId, email, role, invitedBy }) {
  const [result] = await conn.execute(
    `INSERT INTO business_invitations (business_id, email, role, invited_by_user_id, expires_at)
     VALUES (?, ?, ?, ?, clock_timestamp() + INTERVAL '${INVITATION_DAYS} days')
     RETURNING id`,
    [businessId, email, role, invitedBy],
  );
  return String(result.insertId);
}

export async function findInvitation(db, businessId, invitationId) {
  const [rows] = await db.execute(
    `SELECT id, email, role, status, expires_at, created_at FROM business_invitations
      WHERE business_id = ? AND id = ?`,
    [businessId, invitationId],
  );
  return rows[0] ?? null;
}

export async function listPendingInvitations(db, businessId) {
  const [rows] = await db.execute(
    `SELECT id, email, role, status, expires_at, created_at FROM business_invitations
      WHERE business_id = ? AND status = 'pending' AND expires_at > clock_timestamp()
      ORDER BY created_at DESC, id DESC
      LIMIT 200`,
    [businessId],
  );
  return rows;
}

export async function countPendingInvitations(db, businessId) {
  const [rows] = await db.execute(
    `SELECT COUNT(*) AS count FROM business_invitations
      WHERE business_id = ? AND status = 'pending' AND expires_at > clock_timestamp()`,
    [businessId],
  );
  return Number(rows[0].count);
}

/** Pending, unexpired invitations addressed to this email, in active businesses. */
export async function listInvitationsForEmail(db, email) {
  const [rows] = await db.execute(
    `SELECT i.id, i.role, i.expires_at, i.created_at, b.name AS business_name,
            inviter.name AS invited_by_name
       FROM business_invitations i
       JOIN businesses b ON b.id = i.business_id
       JOIN users inviter ON inviter.id = i.invited_by_user_id
      WHERE i.email = ? AND i.status = 'pending' AND i.expires_at > clock_timestamp()
        AND b.status = 'active'
      ORDER BY i.created_at DESC, i.id DESC
      LIMIT 50`,
    [email],
  );
  return rows;
}

/** Locks an invitation addressed to this email that can still be answered. */
export async function lockOpenInvitationForEmail(conn, invitationId, email) {
  const [rows] = await conn.execute(
    `SELECT i.id, i.business_id, i.role, b.name AS business_name
       FROM business_invitations i
       JOIN businesses b ON b.id = i.business_id
      WHERE i.id = ? AND i.email = ? AND i.status = 'pending'
        AND i.expires_at > clock_timestamp() AND b.status = 'active'
      FOR UPDATE`,
    [invitationId, email],
  );
  return rows[0] ?? null;
}

export async function closeInvitation(conn, invitationId, { status, respondedBy = null }) {
  await conn.execute(
    `UPDATE business_invitations
        SET status = ?, responded_by_user_id = ?,
            responded_at = CASE WHEN ?::bigint IS NULL THEN NULL ELSE clock_timestamp() END
      WHERE id = ? AND status = 'pending'`,
    [status, respondedBy, respondedBy, invitationId],
  );
}

/** Revokes a pending invitation of this business. Returns whether one was revoked. */
export async function revokeInvitation(conn, businessId, invitationId) {
  const [result] = await conn.execute(
    `UPDATE business_invitations SET status = 'revoked'
      WHERE business_id = ? AND id = ? AND status = 'pending'`,
    [businessId, invitationId],
  );
  return result.affectedRows === 1;
}
