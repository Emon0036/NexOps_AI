import * as repo from './operations.repository.js';

/**
 * The only way an order moves stock (every source: manual, storefront, external). Each movement
 * names the business that owns the SKU and the exact order line, so a mixed cart debits every
 * source once and a return finds its way back to the same SKU, even after the listing grant or
 * the Page that sold it is gone.
 *
 * The caller must hold the product row lock (debit) or the order row lock (restore).
 */

/** The business whose stock a stored line came from. Lines from before 2.2 E03 have no source. */
export const lineSource = (item) => String(item.source_business_id ?? item.business_id);

async function move(conn, { sourceBusinessId, productId, deltaQty, ...movement }) {
  await repo.adjustProductStock(conn, sourceBusinessId, productId, deltaQty);
  await repo.insertMovement(conn, {
    businessId: sourceBusinessId,
    productId,
    deltaQty,
    ...movement,
  });
}

export const debitLine = (conn, { quantity, ...line }) =>
  move(conn, { ...line, deltaQty: -quantity });

/** Puts `quantity` units of a stored order line back into the stock they were taken from. */
export const restoreLine = (conn, item, quantity, { reason, actorUserId }) =>
  move(conn, {
    sourceBusinessId: lineSource(item),
    productId: String(item.product_id),
    deltaQty: quantity,
    reason,
    actorUserId,
    orderId: String(item.order_id),
    orderItemId: String(item.id),
  });
