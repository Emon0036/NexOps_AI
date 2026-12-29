import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../shared/errors.js';
import { insertAuditLog } from '../audit/audit.repository.js';
import { enqueue } from './notifications.repository.js';
import * as orders from './operations.repository.js';
import { applyReturn, applyStatus, getOrder } from './operations.service.js';
import * as repo from './orderRequests.repository.js';

/**
 * Cancellation and return requests from signed-in customers (Commerce 2.2 E07).
 *
 *   cancel: open → approved (the order is cancelled and restocked in the same step) | declined
 *   return: open → approved (the customer may send the items) → received (the items are back) | declined
 *   either: open → withdrawn by the customer
 *
 * Asking changes nothing but the request. Stock moves once, when staff approve a cancellation or
 * record returned items as received. Money is separate: a refund is recorded on its own.
 * Locks: the order first, then the request, like every other change to an order.
 */

const MAX_REQUESTS_PER_ORDER = 5;
const DAY = 86_400_000;
const CANCELLABLE = new Set(['pending', 'confirmed', 'processing']);

const notFound = () => new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');
const conflict = (code, message) => new AppError(409, code, message);

const unreturned = (item) => Number(item.quantity) - Number(item.returned_quantity);

/** What the customer may ask for right now. */
export function requestOptions(
  order,
  items,
  { deliveredAt, windowDays, active, now = Date.now() },
) {
  const returnUntil =
    order.status === 'delivered' && windowDays > 0
      ? new Date((deliveredAt ?? order.updated_at).getTime() + windowDays * DAY)
      : null;
  return {
    canCancel: !active && CANCELLABLE.has(order.status),
    canReturn:
      !active &&
      returnUntil !== null &&
      returnUntil.getTime() > now &&
      items.some((i) => unreturned(i) > 0),
    returnUntil: returnUntil?.toISOString() ?? null,
  };
}

const isActive = (r) => r.status === 'open' || (r.kind === 'return' && r.status === 'approved');

/** The customer's view of their requests on one order, with what they may still ask for. */
export async function customerRequests(db, order, items) {
  const key = [String(order.business_id), String(order.id)];
  const [rows, deliveredAt, windowDays] = await Promise.all([
    repo.listRequests(db, ...key),
    repo.deliveredAt(db, ...key),
    repo.returnWindowDays(db, key[0]),
  ]);
  return {
    requests: rows.map(repo.requestShape),
    ...requestOptions(order, items, { deliveredAt, windowDays, active: rows.some(isActive) }),
  };
}

const lockOwnOrder = async (conn, store, customer, orderNumber) => {
  const order = await orders.lockAccountOrder(
    conn,
    store.businessId,
    customer.accountId,
    orderNumber,
  );
  // Someone else's order and one that does not exist look the same.
  if (!order) throw notFound();
  return order;
};

const audit = (conn, { businessId, orderId, requestId, userId = null }, action, metadata) =>
  insertAuditLog(conn, {
    action,
    resourceType: 'order',
    resourceId: orderId,
    businessId,
    actorUserId: userId,
    requestId,
    metadata,
  });

export async function createRequest(db, store, customer, orderNumber, input, { requestId }) {
  const { businessId } = store;
  return withTransaction(db, async (conn) => {
    const order = await lockOwnOrder(conn, store, customer, orderNumber);
    const orderId = String(order.id);
    if (await repo.findActiveRequest(conn, businessId, orderId))
      throw conflict('REQUEST_OPEN', 'You already have a request on this order.');
    if ((await repo.countRequests(conn, businessId, orderId)) >= MAX_REQUESTS_PER_ORDER)
      throw conflict('REQUEST_LIMIT', 'Contact the store about this order.');

    const items = await orders.listOrderItems(conn, businessId, orderId);
    const allowed = requestOptions(order, items, {
      deliveredAt: await repo.deliveredAt(conn, businessId, orderId),
      windowDays: await repo.returnWindowDays(conn, businessId),
      active: false,
    });
    if (input.kind === 'cancel' && !allowed.canCancel)
      throw conflict('REQUEST_NOT_ALLOWED', 'This order can no longer be cancelled.');
    if (input.kind === 'return') {
      if (!allowed.canReturn)
        throw conflict('REQUEST_NOT_ALLOWED', 'This order can no longer be returned online.');
      for (const { itemId, quantity } of input.items) {
        const item = items.find((i) => String(i.id) === itemId);
        if (!item) throw notFound();
        if (quantity > unreturned(item))
          throw conflict('INVALID_RETURN', 'That is more units than you can return.');
      }
    }
    const id = await repo.insertRequest(conn, {
      businessId,
      orderId,
      accountId: customer.accountId,
      ...input,
    });
    if (input.kind === 'return') await repo.insertRequestItems(conn, id, input.items);
    await audit(conn, { businessId, orderId, requestId }, 'order.request_created', {
      kind: input.kind,
      reason: input.reason,
    });
    return { orderId };
  });
}

export async function withdrawRequest(db, store, customer, orderNumber, id, { requestId }) {
  const { businessId } = store;
  return withTransaction(db, async (conn) => {
    const order = await lockOwnOrder(conn, store, customer, orderNumber);
    const orderId = String(order.id);
    const request = await repo.findRequest(conn, businessId, orderId, id);
    if (!request) throw notFound();
    if (request.status !== 'withdrawn') {
      if (request.status !== 'open')
        throw conflict('REQUEST_CLOSED', 'The store already answered this request.');
      await repo.setRequestStatus(conn, id, 'withdrawn');
      await audit(conn, { businessId, orderId, requestId }, 'order.request_withdrawn', {
        kind: request.kind,
      });
    }
    return { orderId };
  });
}

/** Staff approve or decline. Repeating the same answer changes nothing. */
export async function decideRequest(db, m, actor, orderId, id, { decision, note }) {
  await withTransaction(db, async (conn) => {
    if (!(await orders.lockOrder(conn, m.businessId, orderId))) throw notFound();
    const request = await repo.findRequest(conn, m.businessId, orderId, id);
    if (!request) throw notFound();
    if (request.status === decision) return;
    // An approved return that never arrives can still be closed.
    const undecided =
      request.status === 'open' ||
      (request.kind === 'return' && request.status === 'approved' && decision === 'declined');
    if (!undecided) throw conflict('REQUEST_CLOSED', `This request is already ${request.status}.`);

    await repo.setRequestStatus(conn, id, decision, { userId: actor.userId, note });
    await audit(conn, { ...actor, businessId: m.businessId, orderId }, 'order.request_decided', {
      kind: request.kind,
      decision,
    });
    // Cancelling sends its own email; every other answer is news by itself.
    if (request.kind === 'cancel' && decision === 'approved')
      await applyStatus(conn, m, actor, orderId, 'cancelled', {
        note: 'The customer asked to cancel.',
      });
    else await enqueue(conn, m.businessId, orderId, `request:${id}:${decision}`);
  });
  return getOrder(db, m, orderId);
}

/** The returned items arrived. The only step of a return request that can change stock. */
export async function receiveReturn(db, m, actor, orderId, id, { restock, note }) {
  await withTransaction(db, async (conn) => {
    if (!(await orders.lockOrder(conn, m.businessId, orderId))) throw notFound();
    const request = await repo.findRequest(conn, m.businessId, orderId, id);
    if (!request || request.kind !== 'return') throw notFound();
    if (request.status === 'received') return;
    if (request.status !== 'approved')
      throw conflict('REQUEST_CLOSED', 'Approve the return before recording it as received.');
    const lines = new Map(
      (await orders.listOrderItems(conn, m.businessId, orderId)).map((l) => [String(l.id), l]),
    );
    await repo.setRequestStatus(conn, id, 'received');
    const closed = await applyReturn(conn, m, actor, orderId, {
      items: (await repo.listRequestItems(conn, id)).map(({ itemId, quantity }) => ({
        itemId,
        returnedQuantity: Number(lines.get(itemId).returned_quantity) + quantity,
      })),
      restock,
      returnReason: request.reason,
      note,
    });
    // A full return already sends the 'returned' email.
    if (!closed) await enqueue(conn, m.businessId, orderId, `request:${id}:received`);
  });
  return getOrder(db, m, orderId);
}
