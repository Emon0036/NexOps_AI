import { grantIsEffective } from '../storefront/listingRules.js';

/** Tenant-scoped media queries. Every lookup by ID includes the business. */

export async function countMedia(db, businessId) {
  const [[row]] = await db.execute(
    'SELECT COUNT(*) AS count FROM media_assets WHERE business_id=?',
    [businessId],
  );
  return Number(row.count);
}

export async function insertMedia(db, input) {
  const [result] = await db.execute(
    `INSERT INTO media_assets
       (business_id, storage_key, mime_type, byte_size, width, height, sha256, created_by_user_id)
     VALUES (?,?,?,?,?,?,?,?) RETURNING id`,
    [
      input.businessId,
      input.storageKey,
      input.mimeType,
      input.byteSize,
      input.width,
      input.height,
      input.sha256,
      input.createdByUserId,
    ],
  );
  return String(result.insertId);
}

export async function findMedia(db, businessId, id) {
  const [rows] = await db.execute('SELECT * FROM media_assets WHERE business_id=? AND id=?', [
    businessId,
    id,
  ]);
  return rows[0] ?? null;
}

/** Media rows of this business among `ids` (anything else is silently absent). */
export async function findMediaByIds(db, businessId, ids) {
  if (ids.length === 0) return [];
  const [rows] = await db.query('SELECT * FROM media_assets WHERE business_id=? AND id IN (?)', [
    businessId,
    ids,
  ]);
  return rows;
}

/**
 * A media file the public may load: the logo or hero of a published store of an active
 * business, or an image of a visible, active product in such a store. Draft products and
 * unpublished stores never qualify, even with a known key.
 */
export async function findPublicMedia(db, storageKey) {
  const [rows] = await db.execute(
    `SELECT m.* FROM media_assets m
       JOIN storefronts s ON s.business_id = m.business_id AND s.status = 'published'
       JOIN businesses b ON b.id = m.business_id AND b.status = 'active'
      WHERE m.storage_key = ?
        AND (s.logo_media_id = m.id OR s.hero_media_id = m.id
          -- Images used by the published store theme (Commerce 2.2 E01B); drafts stay private.
          OR EXISTS (SELECT 1 FROM storefront_revision_media rm
                      WHERE rm.business_id = m.business_id AND rm.media_id = m.id
                        AND rm.revision_id = s.published_revision_id)
          OR EXISTS (
              SELECT 1 FROM product_images pi
                JOIN products p ON p.business_id = pi.business_id AND p.id = pi.product_id
               WHERE pi.business_id = m.business_id AND pi.media_id = m.id
                 AND p.storefront_visible = TRUE AND p.status = 'active'))`,
    [storageKey],
  );
  if (rows[0]) return rows[0];
  // Commerce 2.2: a photo of a SKU that a published store shows through an effective grant.
  // The photo stays with the source business, which may have no published store of its own.
  const [granted] = await db.execute(
    `SELECT m.* FROM media_assets m
       JOIN businesses b ON b.id = m.business_id AND b.status = 'active'
      WHERE m.storage_key = ?
        AND EXISTS (
              SELECT 1 FROM product_images pi
                JOIN products p ON p.business_id = pi.business_id AND p.id = pi.product_id
                JOIN store_listings l ON l.source_business_id = p.business_id AND l.product_id = p.id
                JOIN storefronts s ON s.business_id = l.store_business_id AND s.status = 'published'
               WHERE pi.business_id = m.business_id AND pi.media_id = m.id
                 AND p.status = 'active' AND l.published = TRUE AND ${grantIsEffective('l')})`,
    [storageKey],
  );
  return granted[0] ?? null;
}
