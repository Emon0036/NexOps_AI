import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { AppError } from '../../shared/errors.js';
import { hashRequest } from '../operations/orderPlacement.js';
import { grantIsEffective } from '../storefront/listingRules.js';

export function seal(config, aad, data) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(config.commerce.key, 'base64'), iv);
  cipher.setAAD(Buffer.from(aad));
  return Buffer.concat([
    iv,
    cipher.update(JSON.stringify(data), 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString('base64');
}
export function open(config, aad, encrypted) {
  try {
    const raw = Buffer.from(encrypted, 'base64');
    const cipher = createDecipheriv(
      'aes-256-gcm',
      Buffer.from(config.commerce.key, 'base64'),
      raw.subarray(0, 12),
    );
    cipher.setAAD(Buffer.from(aad));
    cipher.setAuthTag(raw.subarray(-16));
    return JSON.parse(
      Buffer.concat([cipher.update(raw.subarray(12, -16)), cipher.final()]).toString(),
    );
  } catch {
    throw new AppError(
      409,
      'KEY_UNAVAILABLE',
      'Cannot unlock this connection. Check the server encryption key.',
    );
  }
}
export const binding = (c) => [c.business_id, c.provider, c.public_id].join(':');
export async function connection(db, businessId, provider, lock = false) {
  const [[row]] = await db.execute(
    'SELECT * FROM external_connections WHERE business_id=? AND provider=?' +
      (lock ? ' FOR UPDATE' : ''),
    [businessId, provider],
  );
  return row;
}
export async function enqueue(db, config, c, data) {
  const digest = hashRequest(data);
  const payload = seal(config, binding(c) + ':' + digest, data);
  try {
    await db.execute(
      'INSERT INTO external_events(business_id,connection_id,remote_id,version,digest,payload) VALUES (?,?,?,?,?,?)',
      [c.business_id, c.id, data.id, new Date(data.updatedAt), digest, payload],
    );
    return { duplicate: false };
  } catch (e) {
    if (e.code !== 'ER_DUP_ENTRY') throw e;
    return { duplicate: true };
  }
}

/**
 * The local SKUs a remote item may be matched to: this business's own, and those another business
 * currently grants to its store. Share-locked, so neither can change while a mapping is saved.
 */
export async function findSku(tx, businessId, sku) {
  const [own] = await tx.execute(
    `SELECT p.id,p.name,p.status,p.sku,p.business_id AS "sourceId",NULL AS "listingId",NULL AS "sourceName"
 FROM products p WHERE p.business_id=? AND lower(p.sku)=lower(?) FOR SHARE`,
    [businessId, sku],
  );
  const [shared] = await tx.execute(
    `SELECT p.id,p.name,p.status,p.sku,p.business_id AS "sourceId",l.id AS "listingId",b.name AS "sourceName"
 FROM store_listings l JOIN products p ON p.business_id=l.source_business_id AND p.id=l.product_id
 JOIN businesses b ON b.id=l.source_business_id
 WHERE l.store_business_id=? AND lower(p.sku)=lower(?) AND ${grantIsEffective('l')} FOR SHARE OF l, p`,
    [businessId, sku],
  );
  return [...own, ...shared];
}

/** The grants behind shared lines that still hold, kept from being revoked until the order is in. */
export async function lockGrants(tx, businessId, listingIds) {
  if (!listingIds.length) return new Map();
  const [rows] = await tx.query(
    `SELECT l.id,l.source_business_id,l.product_id FROM store_listings l
 WHERE l.store_business_id=? AND l.id IN (?) AND ${grantIsEffective('l')} ORDER BY l.id FOR SHARE OF l`,
    [businessId, listingIds],
  );
  return new Map(
    rows.map((r) => [`${r.source_business_id}:${r.product_id}`, { listingId: String(r.id) }]),
  );
}

const mappingProblem = (m) =>
  m.listingId && !Number(m.granted)
    ? 'grant_ended'
    : m.localSku !== m.sku
      ? 'sku_changed'
      : m.status !== 'active'
        ? 'not_active'
        : null;

export async function overview(db, config, id, { eventPage = 1, mappingPage = 1 } = {}) {
  if (!config.commerce.key) return { configured: false, connections: [] };
  const [rows] = await db.execute(
    'SELECT id,provider,enabled,public_id AS "publicId",origin,last_sync AS "lastSync" FROM external_connections WHERE business_id=?',
    [id],
  );
  for (const row of rows) {
    row.enabled = Boolean(row.enabled);
    const params = [id, row.id];
    [row.mappings] = await db.execute(
      `SELECT m.remote_id AS "remoteId",NULLIF(m.variant_id,'') AS "variantId",m.sku,p.name,p.sku AS "localSku",p.status,m.listing_id AS "listingId",
 EXISTS(SELECT 1 FROM store_listings l WHERE l.id=m.listing_id AND ${grantIsEffective('l')}) AS granted,
 CASE WHEN m.listing_id IS NULL THEN NULL ELSE b.name END AS "sourceName"
 FROM external_mappings m JOIN products p ON p.id=m.product_id AND p.business_id=m.source_business_id
 JOIN businesses b ON b.id=m.source_business_id
 WHERE m.business_id=? AND m.connection_id=? ORDER BY m.remote_id,m.variant_id LIMIT 21 OFFSET ?`,
      [...params, (mappingPage - 1) * 20],
    );
    [row.events] = await db.execute(
      `SELECT e.id,e.remote_id AS "remoteId",e.version,e.state,e.attempts,e.failure,CASE WHEN e.state='queued' AND e.attempts>0 THEN e.due ELSE NULL END AS "retryAt",x.remote_status AS "remoteStatus",o.order_number AS "orderNumber",o.status AS "localStatus"
 FROM external_events e LEFT JOIN external_orders x ON x.business_id=e.business_id AND x.connection_id=e.connection_id AND x.remote_id=e.remote_id
 LEFT JOIN orders o ON o.business_id=e.business_id AND o.id=x.order_id
 WHERE e.business_id=? AND e.connection_id=? ORDER BY e.state IN ('failed','review') DESC,e.id DESC LIMIT 21 OFFSET ?`,
      [...params, (eventPage - 1) * 20],
    );
    row.moreEvents = row.events.length > 20;
    row.events = row.events.slice(0, 20);
    row.moreMappings = row.mappings.length > 20;
    row.mappings = row.mappings.slice(0, 20).map(({ listingId, granted, ...m }) => ({
      ...m,
      problem: mappingProblem({ ...m, listingId, granted }),
    }));
    const [[open]] = await db.execute(
      "SELECT COUNT(*) FILTER (WHERE state='failed') AS failed,COUNT(*) FILTER (WHERE state='review') AS review,COUNT(*) FILTER (WHERE state='queued') AS queued FROM external_events WHERE business_id=? AND connection_id=?",
      params,
    );
    row.counts = {
      failed: Number(open.failed),
      review: Number(open.review),
      queued: Number(open.queued),
    };
    delete row.id;
  }
  return { configured: true, wooAvailable: config.commerce.origins.length > 0, connections: rows };
}
