import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../shared/errors.js';
import { createInTransaction, cents, mergeItems } from '../operations/orderPlacement.js';
import { insertCustomer } from '../operations/operations.repository.js';
import { binding, lockGrants, open } from './external.repository.js';
import { snapshotHash } from './adapters.js';

const terminal = new Set(['cancelled', 'failed', 'refunded']);
const rank = { pending: 0, 'on-hold': 1, processing: 2, completed: 3 };
async function apply(tx, config, c, event) {
  const { business_id: businessId, id: connectionId } = c;
  const args = [businessId, connectionId, event.remote_id];
  const [[newer]] = await tx.execute(
    "SELECT id FROM external_events WHERE business_id=? AND connection_id=? AND remote_id=? AND version>? AND NOT (failure IS NOT DISTINCT FROM 'INVALID_SNAPSHOT') LIMIT 1",
    [...args, event.version],
  );
  if (newer) return ['ignored', 'OLDER_VERSION'];
  const [[existing]] = await tx.execute(
    'SELECT * FROM external_orders WHERE business_id=? AND connection_id=? AND remote_id=? FOR UPDATE',
    args,
  );
  const data = open(config, binding(c) + ':' + event.digest, event.payload);
  const fingerprint = snapshotHash(data);
  if (existing) {
    if (event.version < existing.version) return ['ignored', 'OLDER_VERSION'];
    if (existing.snapshot_hash !== fingerprint) return ['review', 'SNAPSHOT_CHANGED'];
    if (event.version.getTime() === existing.version.getTime())
      return ['review', 'VERSION_COLLISION'];
    if (terminal.has(existing.remote_status) || rank[data.status] < rank[existing.remote_status])
      return ['review', 'STATUS_CONFLICT'];
    await tx.execute(
      'UPDATE external_orders SET version=?,remote_status=? WHERE business_id=? AND connection_id=? AND remote_id=?',
      [event.version, data.status, ...args],
    );
    // Fulfilment and returns are local decisions, never implicit writes from a remote callback.
    return terminal.has(data.status) ? ['review', 'CHECK_RETURN'] : ['done'];
  }
  let orderId = null;
  if (!terminal.has(data.status)) {
    const listingIds = [];
    const items = [],
      prices = new Map(),
      skus = new Map();
    for (const line of data.items) {
      const [[mapping]] = await tx.execute(
        'SELECT product_id,sku,source_business_id,listing_id FROM external_mappings WHERE business_id=? AND connection_id=? AND remote_id=? AND variant_id=?',
        // A variant never falls back to a mapping of its parent product.
        [businessId, connectionId, line.id, line.variantId ?? ''],
      );
      if (!mapping || mapping.sku !== line.sku)
        throw new AppError(409, 'MAPPING_REQUIRED', 'Check product mapping.');
      const productId = String(mapping.product_id);
      items.push({
        productId,
        quantity: line.quantity,
        sourceBusinessId: String(mapping.source_business_id),
      });
      if (mapping.listing_id) listingIds.push(mapping.listing_id);
      prices.set(productId, cents(line.unitPrice));
      skus.set(productId, line.sku);
    }
    const grants = await lockGrants(tx, businessId, listingIds);
    if (grants.size !== listingIds.length)
      throw new AppError(409, 'GRANT_ENDED', 'A shared item may no longer be sold here.');
    const shipping = data.shipping ?? {};
    const placed = await createInTransaction(tx, {
      businessId,
      source: 'external',
      actor: { userId: null },
      items: mergeItems(items),
      externalPrices: prices,
      expectedCurrency: data.currency,
      discount: cents(data.discount),
      deliveryFee: cents(data.deliveryFee),
      expectedTotal: cents(data.total),
      paymentMethod: 'External',
      shipping,
      authorizeSource: (sourceId, productId) => grants.get(`${sourceId}:${productId}`) ?? null,
      checkProduct: (p) => p.status === 'active' && p.sku === skus.get(String(p.id)),
      resolveCustomer: (conn) =>
        insertCustomer(conn, businessId, { ...shipping, name: shipping.name || 'External buyer' }),
    });
    orderId = placed.orderId;
  }
  await tx.execute(
    'INSERT INTO external_orders(business_id,connection_id,remote_id,order_id,version,remote_status,snapshot_hash) VALUES(?,?,?,?,?,?,?)',
    [...args, orderId, event.version, data.status, fingerprint],
  );
  return orderId ? ['done'] : ['ignored', 'NO_SALE'];
}

// Connection lock serializes disconnect, mapping edits and workers for this shop.
// Event completion, external identity, stock, order and audit commit together. A process crash
// rolls all of them back, leaving the queued event ready for another worker.
export async function processBatch(db, config) {
  if (!config.commerce.key) return;
  const [rows] = await db.execute(`SELECT e.id,e.business_id,e.connection_id FROM external_events e
 JOIN external_connections c ON c.id=e.connection_id AND c.business_id=e.business_id
 WHERE c.enabled=TRUE AND e.state='queued' AND e.due<=clock_timestamp() ORDER BY e.due,e.id LIMIT 10`);
  for (const row of rows)
    await withTransaction(db, async (tx) => {
      const [[c]] = await tx.execute(
        'SELECT * FROM external_connections WHERE business_id=? AND id=? AND enabled=TRUE FOR UPDATE',
        [row.business_id, row.connection_id],
      );
      if (!c) return;
      const [[event]] = await tx.execute(
        "SELECT * FROM external_events WHERE business_id=? AND connection_id=? AND id=? AND state='queued' AND due<=clock_timestamp() FOR UPDATE",
        [row.business_id, c.id, row.id],
      );
      if (!event) return;
      await tx.query('SAVEPOINT import_order');
      let state, failure;
      try {
        [state, failure] = await apply(tx, config, c, event);
      } catch (error) {
        if (error.code === 'ER_LOCK_DEADLOCK') throw error;
        await tx.query('ROLLBACK TO SAVEPOINT import_order');
        failure = error instanceof AppError ? error.code : 'IMPORT_ERROR';
        state =
          event.attempts >= 4 ||
          [
            'MAPPING_REQUIRED',
            'GRANT_ENDED',
            'PRODUCT_UNAVAILABLE',
            'CURRENCY_MISMATCH',
            'KEY_UNAVAILABLE',
          ].includes(failure)
            ? 'failed'
            : 'queued';
      }
      await tx.execute(
        `UPDATE external_events SET attempts=attempts+1,state=?,failure=?,due=clock_timestamp() + make_interval(secs => ?),
 payload=CASE WHEN ? IN ('queued','failed') THEN payload ELSE NULL END WHERE business_id=? AND connection_id=? AND id=?`,
        [state, failure ?? null, 15 * 2 ** event.attempts, state, row.business_id, c.id, row.id],
      );
      if (state === 'done')
        await tx.execute(
          'UPDATE external_connections SET last_sync=clock_timestamp() WHERE business_id=? AND id=?',
          [row.business_id, c.id],
        );
    });
}

export function startImports(db, config, logger) {
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await processBatch(db, config);
    } catch (error) {
      logger.warn({ code: error?.code ?? 'IMPORT_FAILED' }, 'Store import batch deferred');
    } finally {
      busy = false;
    }
  }, 5000);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}
