import { randomUUID } from 'node:crypto';
import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../shared/errors.js';
import { hashToken, randomToken } from '../../shared/security/tokens.js';
import { insertAuditLog } from '../audit/audit.repository.js';
import { insertProduct } from '../operations/operations.repository.js';
import { hashRequest } from '../operations/orderPlacement.js';
import { authenticated, normalize, wooFamily, wooProduct, wooVariant } from './adapters.js';
import { testShop, wooGet } from './woo.js';
import { binding, connection, enqueue, findSku, open, seal } from './external.repository.js';

const denied = () =>
  new AppError(401, 'INVALID_SIGNATURE', 'Invalid store credentials or signature.');
const conflict = () =>
  new AppError(
    409,
    'STORE_CONFLICT',
    'Connection or mapping changed. Check the shop, product ID and SKU.',
  );
const REASONS = {
  mapped: 'This external item is already mapped. Remove the mapping first to change it.',
  sku_used: 'Another external item already uses this SKU or product.',
  sku_case: 'The SKU differs in upper or lower case. Make both sides identical.',
  archived: 'The product with this SKU is archived. Restore it first.',
  ambiguous:
    'Your store has two items with this SKU, one of them shared. Give one a different SKU.',
  unknown_sku: 'No item in your store has this exact SKU.',
};
const mappingConflict = (reason) => new AppError(409, 'MAPPING_CONFLICT', REASONS[reason]);
const disabled = () =>
  new AppError(409, 'STORE_DISABLED', 'Configure encryption and connect the store first.');
const credentials = (config, c) => open(config, binding(c), c.credentials);
function audit(db, req, action, c, metadata = {}) {
  return insertAuditLog(db, {
    businessId: c.business_id,
    actorUserId: req.auth.userId,
    requestId: req.id,
    action: 'store.' + action,
    resourceType: 'external_store',
    resourceId: String(c.id),
    metadata: { provider: c.provider, ...metadata },
  });
}

/** Notes an order that cannot be imported. Holds no order content, so no personal data. */
const noteRejected = (tx, c, id, fingerprint) =>
  tx.execute(
    "INSERT INTO external_events(business_id,connection_id,remote_id,version,digest,state,failure) VALUES(?,?,?,clock_timestamp(),?,'review','INVALID_SNAPSHOT') ON CONFLICT (connection_id,digest) DO NOTHING",
    [c.business_id, c.id, String(id), hashRequest(['invalid', fingerprint])],
  );
const validId = (id) => Number.isSafeInteger(id) && id > 0;

/** Orders a webhook may have missed. Anything already received is recognized by its digest. */
async function sweep(tx, config, c, rows) {
  const result = { received: 0, duplicates: 0, rejected: 0, more: rows.length === SWEEP_SIZE };
  for (const row of rows) {
    let data;
    try {
      data = normalize('woo', row);
    } catch {
      result.rejected += 1;
      if (!validId(row?.id)) continue;
      const [[noted]] = await tx.execute(
        "SELECT id FROM external_events WHERE business_id=? AND connection_id=? AND remote_id=? AND failure='INVALID_SNAPSHOT' LIMIT 1",
        [c.business_id, c.id, String(row.id)],
      );
      if (!noted) await noteRejected(tx, c, row.id, JSON.stringify(row));
      continue;
    }
    const { duplicate } = await enqueue(tx, config, c, data);
    result[duplicate ? 'duplicates' : 'received'] += 1;
  }
  return result;
}

export async function receive(db, config, req, provider) {
  if (
    !config.commerce.key ||
    !Buffer.isBuffer(req.body) ||
    typeof req.query.connection !== 'string' ||
    !/^[a-f0-9-]{36}$/.test(req.query.connection)
  )
    throw denied();
  const result = await withTransaction(db, async (tx) => {
    const [[c]] = await tx.execute(
      'SELECT * FROM external_connections WHERE public_id=? AND provider=? AND enabled=TRUE FOR UPDATE',
      [req.query.connection, provider],
    );
    if (!c || !authenticated(req, c, provider === 'woo' ? credentials(config, c) : null))
      throw denied();
    let body;
    try {
      body = JSON.parse(req.body.toString('utf8'));
    } catch {
      throw new AppError(400, 'INVALID_JSON', 'Invalid JSON.');
    }
    let data;
    try {
      data = normalize(provider, body);
    } catch (error) {
      // Only an authenticated Woo payload may create a rejection notice. Do not persist PII
      // or let a rejected event supersede a valid order version.
      if (provider !== 'woo' || !validId(body?.id)) throw error;
      await noteRejected(tx, c, body.id, req.body.toString('base64'));
      return { error };
    }
    if (provider === 'custom') {
      const [[previous]] = await tx.execute(
        'SELECT digest FROM external_events WHERE connection_id=? AND remote_id=? AND version=? LIMIT 1',
        [c.id, data.id, new Date(data.updatedAt)],
      );
      if (previous && previous.digest !== hashRequest(data))
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          'Order version already used with different data.',
        );
    }
    return enqueue(tx, config, c, data);
  });
  if (result.error) throw result.error;
  return result;
}

async function connect(tx, config, req, old, input) {
  const id = req.membership.businessId;
  const { provider, origin, key, secret } = input;
  if (old && old.origin !== (origin ?? null)) throw conflict();
  const issued = randomToken();
  const publicId = old?.public_id ?? randomUUID();
  const aad = binding({ business_id: id, provider, public_id: publicId });
  const encrypted =
    provider === 'woo' ? seal(config, aad, { origin, key, secret, webhook: issued }) : null;
  const hash = provider === 'custom' ? hashToken(issued) : null;
  if (old) {
    await tx.execute(
      'UPDATE external_connections SET credentials=?,key_hash=?,enabled=TRUE,revision=revision+1 WHERE business_id=? AND id=?',
      [encrypted, hash, id, old.id],
    );
  } else {
    await tx.execute(
      'INSERT INTO external_connections(business_id,provider,origin,public_id,credentials,key_hash) VALUES(?,?,?,?,?,?)',
      [id, provider, origin ?? null, publicId, encrypted, hash],
    );
  }
  const current = await connection(tx, id, provider);
  await audit(tx, req, old ? 'reconnect' : 'connect', current);
  return { publicId, issued };
}

/** The one local SKU this remote item can be matched to, or why there is none. */
async function match(tx, c, { id, variantId = '', sku }) {
  const found = await findSku(tx, c.business_id, sku);
  const usable = found.filter((p) => p.status !== 'archived');
  const exact = usable.filter((p) => p.sku === sku);
  const [local] = exact;
  const [taken] = await tx.execute(
    `SELECT remote_id,variant_id FROM external_mappings WHERE business_id=? AND connection_id=?
 AND ((remote_id=? AND variant_id=?) OR lower(sku)=lower(?) OR product_id=?)`,
    [c.business_id, c.id, id, variantId, sku, local?.id ?? null],
  );
  let reason = null;
  if (taken.length)
    reason = taken.some((m) => m.remote_id === id && m.variant_id === variantId)
      ? 'mapped'
      : 'sku_used';
  else if (exact.length > 1) reason = 'ambiguous';
  else if (!local && usable.length) reason = 'sku_case';
  else if (!local && found.length) reason = 'archived';
  return { local, reason };
}

async function inspectProduct(tx, c, product) {
  const { local, reason } = await match(tx, c, product);
  const decision = reason ? 'conflict' : local ? 'map' : 'import';
  const preview = hashRequest([
    c.public_id,
    c.revision,
    product,
    local?.id,
    local?.name,
    local?.listingId,
    decision,
  ]);
  return {
    ...product,
    local: local?.name,
    localSource: local?.sourceName ?? undefined,
    decision,
    reason: reason ?? undefined,
    preview,
  };
}

async function map(tx, c, input, remote) {
  const item = remote ?? input;
  const { local, reason } = await match(tx, c, item);
  if (reason) throw mappingConflict(reason);
  if (remote) {
    const checked = await inspectProduct(tx, c, remote);
    if (checked.preview !== input.preview || checked.decision !== input.mode) throw conflict();
  } else if (!local) throw mappingConflict('unknown_sku');
  const target = local ?? {
    // A draft with no stock: nothing reaches the store or its editor until the owner publishes it.
    id: await insertProduct(tx, c.business_id, {
      sku: remote.sku,
      name: remote.name,
      price: remote.price,
      status: 'draft',
      stockQty: 0,
    }),
    sourceId: c.business_id,
    listingId: null,
  };
  await tx.execute(
    'INSERT INTO external_mappings(business_id,connection_id,remote_id,variant_id,sku,product_id,source_business_id,listing_id) VALUES(?,?,?,?,?,?,?,?)',
    [
      c.business_id,
      c.id,
      item.id,
      item.variantId ?? '',
      item.sku,
      target.id,
      target.sourceId,
      target.listingId,
    ],
  );
  return { productId: String(target.id), shared: target.listingId !== null };
}

const SWEEP_SIZE = 20;
const SWEEP_DAYS = 7;
const ORDER_FIELDS =
  'id,date_modified_gmt,currency,status,total,shipping_total,discount_total,total_tax,fee_lines,line_items,shipping,billing';

/** Everything an action needs from the shop, fetched and checked before any lock is taken. */
async function fetchRemote(config, auth, { action, id, variantId, productId, page }) {
  const get = (path) => wooGet(config, auth, path);
  const list = (rows) => {
    if (!Array.isArray(rows) || rows.length > 20) throw conflict();
    return rows;
  };
  const family = async (parentId) => {
    const found = wooFamily(await get('products/' + parentId + '?_fields=id,name,type'));
    if (found?.id !== parentId) throw conflict();
    return found;
  };
  if (action === 'preview' && productId) {
    const parent = await family(productId);
    const rows = list(
      await get(
        `products/${productId}/variations?per_page=20&page=${page}&_fields=id,sku,price,attributes`,
      ),
    );
    return rows.map((row) => wooVariant(row, parent));
  }
  if (action === 'preview') {
    const rows = list(
      await get('products?per_page=20&page=' + page + '&_fields=id,name,sku,type,price'),
    );
    return rows.map((row) => {
      const parent = wooFamily(row);
      return parent
        ? { ...parent, decision: 'variants' }
        : (wooProduct.safeParse(row).data ?? null);
    });
  }
  if (action === 'map') {
    const product = variantId
      ? wooVariant(await get(`products/${id}/variations/${variantId}`), await family(id))
      : wooProduct.safeParse(await get('products/' + id)).data;
    if (product?.id !== id || product.variantId !== variantId) throw conflict();
    return product;
  }
  if (action === 'sweep') {
    const since = new Date(Date.now() - SWEEP_DAYS * 86_400_000).toISOString().slice(0, 19);
    return list(
      await get(
        `orders?per_page=${SWEEP_SIZE}&page=${page}&orderby=id&order=asc&dates_are_gmt=true&modified_after=${since}&_fields=${ORDER_FIELDS}`,
      ),
    );
  }
  const order = normalize('woo', await get('orders/' + id));
  if (order.id !== id) throw conflict();
  return order;
}

export async function manage(db, config, req) {
  if (!config.commerce.key) throw disabled();
  const { businessId } = req.membership;
  const input = req.valid.body;
  const { provider, action } = input;
  const before = await connection(db, businessId, provider);
  let remote;
  // Never hold a DB connection or lock while waiting on the provider.
  if (action === 'connect' && provider === 'woo') await testShop(config, input);
  if (action !== 'connect' && !before?.enabled) throw disabled();
  if (provider === 'woo' && ['preview', 'map', 'reconcile', 'sweep'].includes(action))
    remote = await fetchRemote(config, credentials(config, before), input);
  try {
    return await withTransaction(db, async (tx) => {
      const c = await connection(tx, businessId, provider, true);
      if (c?.revision !== before?.revision) throw conflict();
      if (action === 'connect') return connect(tx, config, req, c, input);
      if (!c?.enabled) throw disabled();
      let result = {};
      if (action === 'disconnect') {
        await tx.execute(
          'UPDATE external_connections SET enabled=FALSE,credentials=NULL,key_hash=NULL,revision=revision+1 WHERE business_id=? AND id=?',
          [businessId, c.id],
        );
      } else if (action === 'unmap') {
        const [removed] = await tx.execute(
          'DELETE FROM external_mappings WHERE business_id=? AND connection_id=? AND remote_id=? AND variant_id=? AND lower(sku)=lower(?)',
          [businessId, c.id, input.id, input.variantId ?? '', input.sku],
        );
        if (!removed.affectedRows) throw conflict();
      } else if (action === 'preview') {
        const products = [];
        for (const item of remote) {
          if (!item || item.decision) {
            products.push(item ?? { decision: 'unsupported' });
            continue;
          }
          const product = await inspectProduct(tx, c, item);
          if (remote.filter((p) => p?.sku === product.sku).length > 1)
            Object.assign(product, { decision: 'conflict', reason: 'duplicate' });
          products.push(product);
        }
        result = { products };
      } else if (action === 'map') result = await map(tx, c, input, remote);
      else if (action === 'reconcile') result = await enqueue(tx, config, c, remote);
      else if (action === 'sweep') result = await sweep(tx, config, c, remote);
      else if (action === 'replay') {
        const [update] = await tx.execute(
          "UPDATE external_events SET state='queued',due=clock_timestamp(),attempts=0,failure=NULL WHERE business_id=? AND connection_id=? AND id=? AND state='failed' AND payload IS NOT NULL",
          [businessId, c.id, input.eventId],
        );
        if (!update.affectedRows) throw conflict();
      }
      await audit(tx, req, action, c, {
        eventId: input.eventId,
        productId: result.productId,
        remoteId: input.id,
        variantId: input.variantId,
        shared: result.shared,
        received: result.received,
      });
      return result;
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw conflict();
    throw error;
  }
}
