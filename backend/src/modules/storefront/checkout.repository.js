import { grantIsEffective, linkIsEffective } from './listingRules.js';

/** Checkout queries. The tenant always comes from a published store slug. */

/**
 * Shared lock on the published store (and its business) for the length of the order
 * transaction, so the store cannot be unpublished half-way through placing an order.
 */
export async function lockPublishedStore(conn, slug) {
  const [rows] = await conn.execute(
    `SELECT s.business_id, s.free_delivery_min, s.cod_enabled, s.guest_checkout
       FROM storefronts s
       JOIN businesses b ON b.id = s.business_id AND b.status = 'active'
      WHERE s.slug = ? AND s.status = 'published'
      FOR SHARE`,
    [slug],
  );
  return rows[0] ?? null;
}

export async function lockDeliveryOption(conn, businessId, id) {
  const [rows] = await conn.execute(
    `SELECT id, label, fee, kind FROM storefront_delivery_options
      WHERE business_id = ? AND id = ? FOR SHARE`,
    [businessId, id],
  );
  return rows[0] ?? null;
}

/**
 * The grants that authorize this order's lines from other businesses, checked again now and kept
 * from being revoked or unpublished until the order is written.
 */
export async function lockGrants(conn, businessId, listingIds) {
  if (!listingIds.length) return [];
  const [rows] = await conn.query(
    `SELECT l.id, l.source_business_id, l.product_id FROM store_listings l
      WHERE l.store_business_id = ? AND l.id IN (?) AND l.published = TRUE
        AND ${grantIsEffective('l')}
      ORDER BY l.id FOR SHARE OF l`,
    [businessId, listingIds],
  );
  return rows;
}

/** The linked Page behind a referral key, if it may promote this store now. */
export async function findReferral(db, businessId, ref) {
  const [rows] = await db.execute(
    `SELECT k.id, c.display_name
       FROM store_page_links k
       JOIN channels c ON c.business_id = k.channel_business_id AND c.id = k.channel_id
      WHERE k.store_business_id = ? AND k.ref_slug = ? AND ${linkIsEffective('k')}`,
    [businessId, ref],
  );
  return rows[0] ? { linkId: String(rows[0].id), name: rows[0].display_name } : null;
}

/**
 * The customer record this store already keeps for a signed-in shopper, share-locked. Only the
 * customer row is locked: locking the earlier order could deadlock with its cancellation.
 */
export async function lockCustomerOfAccount(conn, businessId, accountId) {
  const [rows] = await conn.execute(
    `SELECT c.id FROM customers c
      WHERE c.business_id = ? AND c.id = (
        SELECT o.customer_id FROM orders o
         WHERE o.business_id = ? AND o.customer_account_id = ? ORDER BY o.id DESC LIMIT 1)
      FOR SHARE`,
    [businessId, businessId, accountId],
  );
  return rows[0] ?? null;
}

/** The oldest customer of this business with exactly this phone number, share-locked. */
export async function lockCustomerByPhone(conn, businessId, phone) {
  const [rows] = await conn.execute(
    'SELECT id FROM customers WHERE business_id = ? AND phone = ? ORDER BY id LIMIT 1 FOR SHARE',
    [businessId, phone],
  );
  return rows[0] ?? null;
}

/** An order of this store whose tracking token hash matches and has not expired. */
export async function findTrackedOrder(db, slug, tokenHash) {
  const [rows] = await db.execute(
    `SELECT o.*
       FROM orders o
       JOIN storefronts s ON s.business_id = o.business_id
      WHERE s.slug = ? AND o.tracking_token_hash = ? AND o.tracking_expires_at > clock_timestamp()`,
    [slug, tokenHash],
  );
  return rows[0] ?? null;
}

// Orders of one signed-in customer: only ever by the account that placed them.

export async function listAccountOrders(db, businessId, accountId, { page, pageSize }) {
  const [[count]] = await db.execute(
    'SELECT COUNT(*) AS n FROM orders WHERE business_id = ? AND customer_account_id = ?',
    [businessId, accountId],
  );
  const [rows] = await db.execute(
    `SELECT o.order_number, o.status, o.payment_status, o.total, o.currency, o.created_at,
            (SELECT SUM(i.quantity) FROM order_items i
              WHERE i.business_id = o.business_id AND i.order_id = o.id) AS units
       FROM orders o WHERE o.business_id = ? AND o.customer_account_id = ?
      ORDER BY o.created_at DESC, o.id DESC LIMIT ? OFFSET ?`,
    [businessId, accountId, String(pageSize), String((page - 1) * pageSize)],
  );
  return { rows, total: Number(count.n) };
}

export async function findAccountOrder(db, businessId, accountId, orderNumber) {
  const [rows] = await db.execute(
    'SELECT * FROM orders WHERE business_id = ? AND customer_account_id = ? AND lower(order_number) = lower(?)',
    [businessId, accountId, orderNumber],
  );
  return rows[0] ?? null;
}

/** The lines of an order with the address each product has in this store today, if any. */
export async function currentSlugs(db, businessId, orderId) {
  const [rows] = await db.execute(
    `SELECT i.product_id, i.product_name, i.quantity,
            CASE WHEN COALESCE(i.source_business_id, i.business_id) = i.business_id THEN p.slug ELSE l.slug END AS slug
       FROM order_items i
       LEFT JOIN products p ON p.business_id = i.business_id AND p.id = i.product_id
       LEFT JOIN store_listings l ON l.store_business_id = i.business_id
                                 AND l.source_business_id = i.source_business_id
                                 AND l.product_id = i.product_id
      WHERE i.business_id = ? AND i.order_id = ? ORDER BY i.id`,
    [businessId, orderId],
  );
  return rows;
}
