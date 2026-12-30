import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../shared/errors.js';
import { hashPassword, verifyPassword } from '../../shared/security/passwords.js';
import { hashToken, randomToken } from '../../shared/security/tokens.js';
import { insertAuditLog } from '../audit/audit.repository.js';
import * as repo from './accounts.repository.js';
import { MAX_ADDRESSES } from './accounts.schemas.js';

/**
 * Customer accounts for one selling store (Commerce 2.2 E01C). The store is always the business
 * behind the published slug; a Facebook Page link (?ref=) never changes which account is used.
 * Self-service only: every function acts on the signed-in account or on a single-use token.
 *
 * @typedef {{ db: import('../../db/pool.js').PgPool, config: import('../../config/env.js').AppConfig, mailer: import('../../shared/mail/mailer.js').Mailer, logger?: import('pino').Logger }} Deps
 * @typedef {{ businessId: string, slug: string, name: string }} Store
 */

const HOUR = 60 * 60_000;
export const TOKEN_TTL_MS = Object.freeze({
  verify_email: 48 * HOUR,
  reset_password: HOUR,
  change_email: 24 * HOUR,
});

const invalidCredentials = () =>
  new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
const invalidLink = () =>
  new AppError(400, 'INVALID_TOKEN', 'This link is invalid or has expired. Request a new one.');
const emailTaken = () =>
  new AppError(
    409,
    'EMAIL_TAKEN',
    'An account with this email already exists in this store. Sign in or reset your password.',
  );

const wrongPassword = () =>
  new AppError(400, 'WRONG_PASSWORD', 'Your current password is incorrect.', {
    issues: [
      { location: 'body', path: 'currentPassword', message: 'Your current password is incorrect.' },
    ],
  });

const isDuplicate = (error) => error?.code === 'ER_DUP_ENTRY';

/** The account as the shopper may see it. No password hash, status or internal store id. */
export function publicAccount(row) {
  return {
    id: String(row.id),
    name: row.name,
    email: row.email,
    phone: row.phone ?? null,
    emailVerified: Boolean(row.email_verified_at),
    notifications: {
      orderUpdates: Boolean(row.notify_order_updates),
      requestUpdates: Boolean(row.notify_request_updates),
    },
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export function publicAddress(row) {
  return {
    id: String(row.id),
    label: row.label ?? null,
    recipientName: row.recipient_name,
    phone: row.phone,
    line: row.line,
    area: row.area ?? null,
    city: row.city,
    isDefault: Boolean(row.is_default),
  };
}

/** The token sits in the URL fragment, which browsers never send, so no access log records it. */
const accountLink = (config, store, page, token) =>
  `${config.appOrigin}/store/${store.slug}/account/${page}#token=${encodeURIComponent(token)}`;

/** Sends after commit. A delivery failure is logged without the message and never surfaces. */
async function deliver({ mailer, logger }, message) {
  try {
    await mailer.send(message);
  } catch (error) {
    logger?.error({ err: { code: error?.code ?? 'MAIL_FAILED' } }, 'account email failed');
  }
}

const verifyMessage = (config, store, to, token) => ({
  to,
  subject: `Confirm your email for ${store.name}`,
  text: [
    `Confirm the email address for your ${store.name} account:`,
    '',
    accountLink(config, store, 'verify', token),
    '',
    `The link works once and expires in ${TOKEN_TTL_MS.verify_email / HOUR} hours.`,
    'If you did not create this account, ignore this email.',
  ].join('\n'),
});

async function createSession(conn, config, store, accountId) {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + config.customers.sessionTtlSeconds * 1000);
  const sessionId = await repo.insertSession(conn, {
    businessId: store.businessId,
    accountId,
    tokenHash: hashToken(token),
    expiresAt,
  });
  return { sessionId, token, expiresAt };
}

async function createToken(conn, store, accountId, purpose, newEmail) {
  const token = randomToken();
  await repo.insertToken(conn, {
    businessId: store.businessId,
    accountId,
    purpose,
    tokenHash: hashToken(token),
    newEmail,
    expiresAt: new Date(Date.now() + TOKEN_TTL_MS[purpose]),
  });
  return token;
}

/** Issues a link and retires the earlier ones of its purpose. */
async function issueToken(conn, store, accountId, purpose, newEmail) {
  await repo.retireTokens(conn, store.businessId, accountId, [purpose]);
  return createToken(conn, store, accountId, purpose, newEmail);
}

const audit = (conn, store, accountId, action, requestId, metadata) =>
  insertAuditLog(conn, {
    action,
    resourceType: 'customer_account',
    resourceId: accountId,
    businessId: store.businessId,
    actorUserId: null,
    requestId,
    metadata,
  });

/**
 * Registers a shopper in this store and signs them in. The same email may register at another
 * store; nothing links the account to CRM customers or past orders.
 * @param {Deps} deps @param {Store} store
 */
export async function register(deps, store, input, { requestId, presentedToken }) {
  const { db, config } = deps;
  const passwordHash = await hashPassword(input.password, config.auth.bcryptCost);
  let result;
  try {
    result = await withTransaction(db, async (conn) => {
      if (presentedToken) {
        await repo.revokeSessionByToken(
          conn,
          store.businessId,
          hashToken(presentedToken),
          'logout',
        );
      }
      const accountId = await repo.insertAccount(conn, {
        businessId: store.businessId,
        email: input.email,
        passwordHash,
        name: input.name,
      });
      const session = await createSession(conn, config, store, accountId);
      // A new account has no earlier links. Retiring none would lock a gap in the index, and two
      // shoppers registering at the same moment would deadlock on it.
      const verifyToken = await createToken(conn, store, accountId, 'verify_email');
      await repo.markLoggedIn(conn, store.businessId, accountId);
      await audit(conn, store, accountId, 'customer.registered', requestId);
      const account = await repo.findAccount(conn, store.businessId, accountId);
      return { account, session, verifyToken };
    });
  } catch (error) {
    if (isDuplicate(error)) throw emailTaken();
    throw error;
  }
  await deliver(deps, verifyMessage(config, store, result.account.email, result.verifyToken));
  return { account: publicAccount(result.account), session: result.session };
}

/** @param {Deps} deps @param {Store} store */
export async function login({ db, config }, store, input, { presentedToken }) {
  const row = await repo.findAccountByEmail(db, store.businessId, input.email);
  const ok = await verifyPassword(input.password, row?.password_hash, config.auth.bcryptCost);
  if (!row || !ok || row.status !== 'active') throw invalidCredentials();
  const session = await withTransaction(db, async (conn) => {
    // The password may have been reset, or the account deleted, while it was being checked.
    const current = await repo.lockAccount(conn, store.businessId, String(row.id));
    if (current?.status !== 'active' || current.password_hash !== row.password_hash)
      throw invalidCredentials();
    // Signing in always starts a new session; an old (possibly planted) one is ended.
    if (presentedToken) {
      await repo.revokeSessionByToken(conn, store.businessId, hashToken(presentedToken), 'logout');
    }
    await repo.markLoggedIn(conn, store.businessId, row.id);
    return createSession(conn, config, store, String(row.id));
  });
  return { account: publicAccount(row), session };
}

/** @param {Deps} deps @param {Store} store */
export async function logout({ db }, store, presentedToken) {
  if (!presentedToken) return;
  await repo.revokeSessionByToken(db, store.businessId, hashToken(presentedToken), 'logout');
}

/**
 * Starts password recovery. The answer is the same whether or not the email has an account, and
 * the email is sent after the response path has finished its database work.
 * @param {Deps} deps @param {Store} store
 */
export async function forgotPassword(deps, store, { email }, { requestId }) {
  const { db, config, mailer } = deps;
  // Said before looking the address up, so it reveals nothing about who has an account.
  if (!mailer.enabled)
    throw new AppError(
      503,
      'MAIL_UNAVAILABLE',
      'This store cannot send email right now. Contact the store for help signing in.',
    );
  const row = await repo.findAccountByEmail(db, store.businessId, email);
  if (!row || row.status !== 'active') return;
  const token = await withTransaction(db, async (conn) => {
    const issued = await issueToken(conn, store, String(row.id), 'reset_password');
    await audit(conn, store, String(row.id), 'customer.password_reset_requested', requestId);
    return issued;
  });
  // Not awaited: the response time must not reveal whether a message was sent.
  void deliver(deps, {
    to: row.email,
    subject: `Reset your ${store.name} password`,
    text: [
      `Someone asked to reset the password for your ${store.name} account.`,
      '',
      accountLink(config, store, 'reset', token),
      '',
      `The link works once and expires in ${TOKEN_TTL_MS.reset_password / 60_000} minutes.`,
      'If this was not you, ignore this email; your password stays the same.',
    ].join('\n'),
  });
}

/**
 * Sets a new password from a reset link. The link works once (concurrent uses queue on a row
 * lock), and every session of the account is revoked, including any an attacker may hold.
 * @param {Deps} deps @param {Store} store
 */
export async function resetPassword(deps, store, { token, password }, { requestId }) {
  const { db, config } = deps;
  const passwordHash = await hashPassword(password, config.auth.bcryptCost);
  const account = await withTransaction(db, async (conn) => {
    const found = await repo.lockUsableToken(conn, store.businessId, hashToken(token), [
      'reset_password',
    ]);
    if (!found || !(await repo.useToken(conn, found.id))) throw invalidLink();
    const accountId = String(found.account_id);
    const row = await repo.lockAccount(conn, store.businessId, accountId);
    if (!row || row.status !== 'active') throw invalidLink();
    await repo.setPassword(conn, store.businessId, accountId, passwordHash);
    // Also a pending email change: whoever held the account before may have asked for it.
    await repo.retireTokens(conn, store.businessId, accountId, ['reset_password', 'change_email']);
    const revoked = await repo.revokeAccountSessions(
      conn,
      store.businessId,
      accountId,
      'password_reset',
    );
    await audit(conn, store, accountId, 'customer.password_reset', requestId, {
      sessionsRevoked: revoked,
    });
    return row;
  });
  await deliver(deps, {
    to: account.email,
    subject: `Your ${store.name} password was changed`,
    text: [
      `The password for your ${store.name} account was just reset, and every signed-in device was signed out.`,
      'If this was not you, reset your password again and contact the store.',
    ].join('\n'),
  });
}

/**
 * Confirms an email address from a link: either the address used at registration, or a new
 * address the shopper asked to switch to.
 * @param {Deps} deps @param {Store} store
 */
export async function verifyEmail(deps, store, { token }, { requestId }) {
  const { db } = deps;
  let previous = null;
  let result;
  try {
    result = await withTransaction(db, async (conn) => {
      const found = await repo.lockUsableToken(conn, store.businessId, hashToken(token), [
        'verify_email',
        'change_email',
      ]);
      if (!found || !(await repo.useToken(conn, found.id))) throw invalidLink();
      const accountId = String(found.account_id);
      const row = await repo.lockAccount(conn, store.businessId, accountId);
      if (!row || row.status !== 'active') throw invalidLink();
      if (found.purpose === 'verify_email') {
        if (!row.email_verified_at) {
          await repo.updateAccount(conn, store.businessId, accountId, {
            email_verified_at: new Date(),
          });
        }
        return { kind: 'verified', accountId };
      }
      previous = row.email;
      await repo.updateAccount(conn, store.businessId, accountId, {
        email: found.new_email,
        email_verified_at: new Date(),
      });
      // Links sent to the old address (verification, recovery) stop working.
      await repo.retireTokens(conn, store.businessId, accountId, [
        'verify_email',
        'reset_password',
        'change_email',
      ]);
      await audit(conn, store, accountId, 'customer.email_changed', requestId);
      return { kind: 'changed', accountId, email: found.new_email };
    });
  } catch (error) {
    if (isDuplicate(error)) throw emailTaken();
    throw error;
  }
  if (result.kind === 'changed' && previous) {
    await deliver(deps, {
      to: previous,
      subject: `Your ${store.name} account email was changed`,
      text: [
        `The email for your ${store.name} account was changed to ${result.email}.`,
        'If this was not you, contact the store.',
      ].join('\n'),
    });
  }
  return { status: result.kind };
}

/** @param {Deps} deps @param {Store} store */
export async function resendVerification(deps, store, customer) {
  const { db, config } = deps;
  if (customer.account.email_verified_at) return { sent: false };
  const token = await withTransaction(db, (conn) =>
    issueToken(conn, store, customer.accountId, 'verify_email'),
  );
  await deliver(deps, verifyMessage(config, store, customer.account.email, token));
  return { sent: true };
}

/** @param {Deps} deps @param {Store} store */
export async function updateProfile({ db }, store, customer, input) {
  const fields = {};
  if (input.name !== undefined) fields.name = input.name;
  if (input.phone !== undefined) fields.phone = input.phone;
  await repo.updateAccount(db, store.businessId, customer.accountId, fields);
  return publicAccount(await repo.findAccount(db, store.businessId, customer.accountId));
}

/** Which order emails the shopper wants. Sign-in and security emails are always sent. */
export async function updateNotifications({ db }, store, customer, input) {
  await repo.updateAccount(db, store.businessId, customer.accountId, {
    notify_order_updates: Boolean(input.orderUpdates),
    notify_request_updates: Boolean(input.requestUpdates),
  });
  return publicAccount(await repo.findAccount(db, store.businessId, customer.accountId));
}

/**
 * Changes the password after checking the current one. Every session ends, then this browser
 * gets a new one (rotation), so other devices must sign in again.
 * @param {Deps} deps @param {Store} store
 */
export async function changePassword(deps, store, customer, input, { requestId }) {
  const { db, config } = deps;
  const row = await repo.findAccountByEmail(db, store.businessId, customer.account.email);
  const ok = await verifyPassword(
    input.currentPassword,
    row?.password_hash,
    config.auth.bcryptCost,
  );
  if (!row || !ok) {
    throw wrongPassword();
  }
  const passwordHash = await hashPassword(input.newPassword, config.auth.bcryptCost);
  const session = await withTransaction(db, async (conn) => {
    await repo.setPassword(conn, store.businessId, customer.accountId, passwordHash);
    await repo.retireTokens(conn, store.businessId, customer.accountId, [
      'reset_password',
      'change_email',
    ]);
    await repo.revokeAccountSessions(
      conn,
      store.businessId,
      customer.accountId,
      'password_changed',
    );
    await audit(conn, store, customer.accountId, 'customer.password_changed', requestId);
    return createSession(conn, config, store, customer.accountId);
  });
  await deliver(deps, {
    to: row.email,
    subject: `Your ${store.name} password was changed`,
    text: [
      `The password for your ${store.name} account was just changed. Other devices were signed out.`,
      'If this was not you, reset your password and contact the store.',
    ].join('\n'),
  });
  return session;
}

/**
 * Asks to move the account to a new email. Nothing changes until the link sent to the new
 * address is opened; the current address is told about the request.
 * @param {Deps} deps @param {Store} store
 */
export async function requestEmailChange(deps, store, customer, input) {
  const { db, config } = deps;
  const row = await repo.findAccountByEmail(db, store.businessId, customer.account.email);
  const ok = await verifyPassword(
    input.currentPassword,
    row?.password_hash,
    config.auth.bcryptCost,
  );
  if (!row || !ok) {
    throw wrongPassword();
  }
  if (input.email === row.email) {
    throw new AppError(400, 'SAME_EMAIL', 'This is already your account email.');
  }
  if (await repo.emailTaken(db, store.businessId, input.email, customer.accountId)) {
    throw emailTaken();
  }
  const token = await withTransaction(db, (conn) =>
    issueToken(conn, store, customer.accountId, 'change_email', input.email),
  );
  await deliver(deps, {
    to: input.email,
    subject: `Confirm your new email for ${store.name}`,
    text: [
      `Confirm this address as the new email for your ${store.name} account:`,
      '',
      accountLink(config, store, 'verify', token),
      '',
      `The link works once and expires in ${TOKEN_TTL_MS.change_email / HOUR} hours.`,
      'If you did not ask for this, ignore this email.',
    ].join('\n'),
  });
  await deliver(deps, {
    to: row.email,
    subject: `Email change requested for your ${store.name} account`,
    text: [
      `Someone signed in to your ${store.name} account asked to change its email to ${input.email}.`,
      'Nothing changes unless the link sent to that address is opened.',
      'If this was not you, change your password.',
    ].join('\n'),
  });
}

/**
 * Deletes the signed-in shopper's account: sessions, links, addresses, cart, wishlist and saved
 * chats go with it. Orders stay in the store's records without the link to the account, and the
 * store owner can erase the delivery details on them (operations: eraseCustomer). Orders on their
 * way are not affected, so an open order never traps someone in an account.
 * @param {Deps} deps @param {Store} store
 */
export async function deleteAccount(deps, store, customer, input, { requestId }) {
  const { db, config } = deps;
  const row = await repo.findAccountByEmail(db, store.businessId, customer.account.email);
  const ok = await verifyPassword(
    input.currentPassword,
    row?.password_hash,
    config.auth.bcryptCost,
  );
  if (!row || !ok) throw wrongPassword();
  await withTransaction(db, async (conn) => {
    const { orders } = await repo.closeAccount(conn, store.businessId, customer.accountId);
    await audit(conn, store, customer.accountId, 'customer.account_deleted', requestId, { orders });
  });
  await deliver(deps, {
    to: row.email,
    subject: `Your ${store.name} account was deleted`,
    text: [
      `Your ${store.name} account, saved addresses, wishlist and chats were deleted.`,
      'The store keeps its order records. Contact the store to have your delivery details erased from them.',
      'If this was not you, contact the store.',
    ].join('\n'),
  });
}

// --- Addresses ------------------------------------------------------------------------------

/** @param {Deps} deps @param {Store} store */
export async function listAddresses({ db }, store, customer) {
  const rows = await repo.listAddresses(db, store.businessId, customer.accountId);
  return rows.map(publicAddress);
}

const addressNotFound = () => new AppError(404, 'NOT_FOUND', 'Address not found.');

/** @param {Deps} deps @param {Store} store */
export async function createAddress({ db }, store, customer, input) {
  return withTransaction(db, async (conn) => {
    // The account row lock serialises concurrent adds, so the limit and the default hold.
    await repo.lockAccount(conn, store.businessId, customer.accountId);
    const count = await repo.countAddresses(conn, store.businessId, customer.accountId);
    if (count >= MAX_ADDRESSES) {
      throw new AppError(
        409,
        'ADDRESS_LIMIT',
        `You can save up to ${MAX_ADDRESSES} addresses. Delete one first.`,
      );
    }
    const id = await repo.insertAddress(conn, store.businessId, customer.accountId, input);
    if (count === 0 || input.isDefault) {
      await repo.setDefaultAddress(conn, store.businessId, customer.accountId, id);
    }
    return publicAddress(await repo.findAddress(conn, store.businessId, customer.accountId, id));
  });
}

/** @param {Deps} deps @param {Store} store */
export async function updateAddress({ db }, store, customer, addressId, patch) {
  return withTransaction(db, async (conn) => {
    const found = await repo.findAddress(conn, store.businessId, customer.accountId, addressId);
    if (!found) throw addressNotFound();
    await repo.updateAddress(conn, store.businessId, customer.accountId, addressId, patch);
    return publicAddress(
      await repo.findAddress(conn, store.businessId, customer.accountId, addressId),
    );
  });
}

/** @param {Deps} deps @param {Store} store */
export async function setDefaultAddress({ db }, store, customer, addressId) {
  return withTransaction(db, async (conn) => {
    await repo.lockAccount(conn, store.businessId, customer.accountId);
    const found = await repo.findAddress(conn, store.businessId, customer.accountId, addressId);
    if (!found) throw addressNotFound();
    await repo.setDefaultAddress(conn, store.businessId, customer.accountId, addressId);
    const rows = await repo.listAddresses(conn, store.businessId, customer.accountId);
    return rows.map(publicAddress);
  });
}

/** Deletes an address; when it was the default, the newest remaining one becomes the default. */
export async function deleteAddress({ db }, store, customer, addressId) {
  return withTransaction(db, async (conn) => {
    await repo.lockAccount(conn, store.businessId, customer.accountId);
    const found = await repo.findAddress(conn, store.businessId, customer.accountId, addressId);
    if (!found) throw addressNotFound();
    await repo.deleteAddress(conn, store.businessId, customer.accountId, addressId);
    if (found.is_default) {
      const next = await repo.newestAddressId(conn, store.businessId, customer.accountId);
      if (next) await repo.setDefaultAddress(conn, store.businessId, customer.accountId, next);
    }
    const rows = await repo.listAddresses(conn, store.businessId, customer.accountId);
    return rows.map(publicAddress);
  });
}
