import { createHash, randomUUID } from 'node:crypto';
import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../shared/errors.js';
import { hashToken, randomToken } from '../../shared/security/tokens.js';
import { insertAuditLog } from '../audit/audit.repository.js';
import * as repo from './operations.repository.js';
import { debitLine } from './stockLedger.js';

/**
 * The single order-creation path for every source (admin "manual", "storefront", later
 * "external"). Callers resolve their own tenant, customer and pricing inputs; this module owns
 * the invariants:
 *
 * - Locks in one order: the caller's `beforeLock` rows (e.g. the published store, shared), then
 *   the customer, then products by ascending (stock-owning business, product ID) (exclusive).
 *   Prices and stock are read under those locks, never taken from the client.
 * - The order belongs to `businessId`. A line may take its stock from another business only when
 *   the caller's `authorizeSource` accepts it in the same transaction; without that hook every
 *   foreign line is refused. If any line fails, nothing is written.
 * - Stock is decremented exactly once, here, with one inventory movement per line. Later status
 *   changes never decrement again (cancel/return restore once, in operations.service).
 * - Idempotency: (business_id, request_key) is unique and bound to `requestHash`. A retry with
 *   the same payload returns the original order (even if it raced the first request); the same
 *   key with a different payload is a 409.
 * - Order, items, stock, movements and the audit entry commit together or not at all.
 */

const DEADLOCK_RETRIES = 1;

/** Integer minor units (BigInt) from a DECIMAL string such as "1250.50". */
export function cents(value = '0') {
  const [whole = '0', fraction = ''] = String(value).split('.');
  return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
}
/** DECIMAL string from integer minor units. */
export function decimal(value) {
  const n = BigInt(value);
  return `${n / 100n}.${String(n % 100n).padStart(2, '0')}`;
}

/** Stable SHA-256 of a request's normalized content (keys in the caller's fixed order). */
export function hashRequest(normalized) {
  return createHash('sha256').update(JSON.stringify(normalized), 'utf8').digest('hex');
}

const ascending = (a, b) => (BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0);

/**
 * Merges repeated product IDs, sorted by ID. `sourceBusinessId` is only given for lines that take
 * stock from another business than the order's.
 */
export function mergeItems(items) {
  const merged = new Map();
  for (const item of items) {
    const known = merged.get(item.productId);
    if (known) known.quantity += item.quantity;
    else merged.set(item.productId, { ...item });
  }
  return [...merged.values()].sort((a, b) => ascending(a.productId, b.productId));
}

/** Every order path locks SKUs in this one order, so two carts can never wait on each other. */
const inLockOrder = (items, businessId) =>
  items
    .map((item) => ({ ...item, sourceBusinessId: item.sourceBusinessId ?? businessId }))
    .sort(
      (a, b) =>
        ascending(a.sourceBusinessId, b.sourceBusinessId) || ascending(a.productId, b.productId),
    );

const isRequestKeyConflict = (error) =>
  error?.code === 'ER_DUP_ENTRY' && String(error.message).includes('uq_orders_business_request');

function newTracking(ttlDays) {
  const token = randomToken();
  return {
    token,
    hash: hashToken(token).toString('hex'),
    expiresAt: new Date(Date.now() + ttlDays * 86_400_000),
  };
}

/** Problem raised while checking lines; `details.items` names each affected product ID. */
export class OrderLineError extends AppError {}

export async function createInTransaction(conn, req) {
  const context = (await req.beforeLock?.(conn)) ?? {};
  const customerId = await req.resolveCustomer(conn, context);

  const lines = [];
  const problems = [];
  let subtotal = 0n;
  for (const item of inLockOrder(req.items, String(req.businessId))) {
    const { productId, quantity, sourceBusinessId } = item;
    const foreign = sourceBusinessId !== String(req.businessId);
    const grant = foreign ? req.authorizeSource?.(sourceBusinessId, productId, context) : null;
    const row =
      foreign && !grant ? null : await repo.lockProduct(conn, sourceBusinessId, productId);
    const unavailable = !row || (req.checkProduct && !req.checkProduct(row, { foreign }));
    if (unavailable) {
      problems.push({ productId, problem: 'unavailable' });
      continue;
    }
    const stock = Number(row.stock_qty);
    if (quantity > stock) {
      problems.push({ productId, problem: 'insufficient', available: stock, name: row.name });
      continue;
    }
    const unit = req.source === 'external' ? req.externalPrices.get(productId) : cents(row.price);
    if (typeof unit !== 'bigint' || unit < 0n)
      throw new AppError(409, 'INVALID_PRICE', 'Missing external price.');
    const line = unit * BigInt(quantity);
    subtotal += line;
    lines.push({
      productId,
      sourceBusinessId,
      listingId: grant?.listingId ?? null,
      variantOptions:
        typeof row.variant_options === 'string'
          ? JSON.parse(row.variant_options)
          : (row.variant_options ?? null),
      productName: row.name,
      productSku: row.sku,
      category: row.category,
      quantity,
      unitPrice: decimal(unit),
      unitCost: row.cost ?? null,
      lineTotal: decimal(line),
    });
  }
  if (problems.length) {
    const unavailable = problems.find((p) => p.problem === 'unavailable');
    if (unavailable && !req.checkProduct) {
      throw new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');
    }
    const first = problems.find((p) => p.problem === 'insufficient');
    throw unavailable
      ? new OrderLineError(409, 'PRODUCT_UNAVAILABLE', 'An item is no longer available.', {
          items: problems,
        })
      : new OrderLineError(409, 'INSUFFICIENT_STOCK', `Not enough stock for ${first.name}.`, {
          items: problems.map(({ name: _name, ...rest }) => rest),
        });
  }

  // The storefront works out discount and delivery from the locked lines (`price`); other
  // sources state both amounts.
  const priced = req.price
    ? req.price({ lines, subtotal, context })
    : { discount: req.discount ?? 0n, deliveryFee: req.deliveryFee ?? 0n };
  const { discount, deliveryFee } = priced;
  if (discount > subtotal)
    throw new AppError(400, 'INVALID_TOTAL', 'Discount cannot exceed the order subtotal.');
  const total = subtotal - discount + deliveryFee;
  if (req.expectedTotal !== undefined && req.expectedTotal !== total) {
    throw new AppError(409, 'QUOTE_CHANGED', 'Prices or delivery changed. Check the new total.');
  }

  const currency = await repo.businessCurrency(conn, req.businessId);
  if (req.source === 'external' && currency !== req.expectedCurrency)
    throw new AppError(409, 'CURRENCY_MISMATCH', 'Order currency does not match this business.');
  const orderNumber = `NX-${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`;
  const tracking = req.trackingTtlDays ? newTracking(req.trackingTtlDays) : null;
  const shipping = req.shipping ?? {};
  const id = await repo.insertOrder(conn, {
    businessId: req.businessId,
    customerId,
    orderNumber,
    paymentMethod: req.paymentMethod ?? 'COD',
    source: req.source,
    subtotal: decimal(subtotal),
    discount: decimal(discount),
    deliveryFee: decimal(deliveryFee),
    total: decimal(total),
    currency,
    requestKey: req.requestKey ?? null,
    requestHash: req.requestKey ? req.requestHash : null,
    shipping,
    deliveryLabel: context.deliveryLabel ?? null,
    customerNote: req.customerNote ?? null,
    trackingTokenHash: tracking?.hash ?? null,
    trackingExpiresAt: tracking?.expiresAt ?? null,
    customerAccountId: req.customerAccountId ?? null,
    referral: context.referral ?? null,
    deliveryKind: context.deliveryKind ?? null,
  });
  for (const [index, line] of lines.entries()) {
    const orderItemId = await repo.insertOrderItem(conn, {
      businessId: req.businessId,
      orderId: id,
      ...line,
      discount: decimal(priced.lineDiscounts?.[index] ?? 0n),
    });
    await debitLine(conn, {
      sourceBusinessId: line.sourceBusinessId,
      productId: line.productId,
      quantity: line.quantity,
      reason: `Order ${orderNumber}`,
      actorUserId: req.actor.userId ?? null,
      orderId: id,
      orderItemId,
    });
  }
  await req.afterInsert?.(conn, { orderId: id, priced });
  await insertAuditLog(conn, {
    action: 'order.created',
    resourceType: 'order',
    resourceId: id,
    businessId: req.businessId,
    actorUserId: req.actor.userId ?? null,
    requestId: req.actor.requestId,
    // No buyer details: audit metadata must stay free of PII.
    metadata: { orderNumber, total: decimal(total), source: req.source },
  });
  return { orderId: id, replayed: false, tracking };
}

async function replay(db, req, existing) {
  // Orders created before request hashes existed (NULL) keep the old replay behaviour.
  if (existing.request_hash && existing.request_hash !== req.requestHash) {
    throw new AppError(
      409,
      'IDEMPOTENCY_KEY_REUSED',
      'This request key was already used for a different order.',
    );
  }
  let tracking = null;
  if (req.trackingTtlDays) {
    // Only a hash is stored, so a replay issues a fresh token; the lost one stops working.
    tracking = newTracking(req.trackingTtlDays);
    await repo.replaceTracking(db, req.businessId, String(existing.id), tracking);
  }
  return { orderId: String(existing.id), replayed: true, tracking };
}

/**
 * The earlier order for this request key, as a replay (or a 409 if the payload differs);
 * null when the key is new. Lets callers answer a retry before re-validating a cart whose
 * products may have changed since the first, successful request.
 * @param {import('../../db/pool.js').PgPool} db
 * @param {{ businessId: string, requestKey?: string, requestHash?: string, trackingTtlDays?: number }} req
 */
export async function replayExisting(db, req) {
  if (!req.requestKey) return null;
  const existing = await repo.findOrderByRequest(db, req.businessId, req.requestKey);
  return existing ? replay(db, req, existing) : null;
}

/**
 * @param {import('../../db/pool.js').PgPool} db
 * @param {{
 *   businessId: string,
 *   actor: { userId: string | null, requestId?: string },
 *   source: 'manual' | 'storefront' | 'external',
 *   items: Array<{ productId: string, quantity: number, sourceBusinessId?: string }>,  // from mergeItems
 *   resolveCustomer: (conn: any, context: object) => Promise<string>,
 *   beforeLock?: (conn: any) => Promise<object>,
 *   authorizeSource?: (sourceBusinessId: string, productId: string, context: object) => null | { listingId: string },
 *   checkProduct?: (row: object, line: { foreign: boolean }) => boolean,  // false = unavailable
 *   discount?: bigint, deliveryFee?: bigint,  // stated amounts, or `price` instead
 *   price?: (input: { lines: object[], subtotal: bigint, context: object }) =>
 *     { discount: bigint, deliveryFee: bigint, lineDiscounts: bigint[] },
 *   afterInsert?: (conn: any, placed: { orderId: string, priced: object }) => Promise<void>,
 *   customerAccountId?: string | null,
 *   expectedTotal?: bigint,
 *   paymentMethod?: string,
 *   requestKey?: string, requestHash?: string,
 *   shipping?: object, customerNote?: string | null,
 *   trackingTtlDays?: number,
 * }} req
 * @returns {Promise<{ orderId: string, replayed: boolean, tracking: null | { token: string, expiresAt: Date } }>}
 */
export async function placeOrder(db, req) {
  const replayed = await replayExisting(db, req);
  if (replayed) return replayed;
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await withTransaction(db, (conn) => createInTransaction(conn, req));
    } catch (error) {
      // A concurrent duplicate committed first: answer as a replay of that order.
      if (req.requestKey && isRequestKeyConflict(error)) {
        const existing = await repo.findOrderByRequest(db, req.businessId, req.requestKey);
        if (existing) return replay(db, req, existing);
      }
      if (error?.code === 'ER_LOCK_DEADLOCK' && attempt < DEADLOCK_RETRIES) continue;
      throw error;
    }
  }
}
