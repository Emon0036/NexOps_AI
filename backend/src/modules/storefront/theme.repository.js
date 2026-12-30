import { linkIsEffective } from './listingRules.js';

/** Store theme revisions (Commerce 2.2 E01B). The business always comes from membership. */

const parse = (value) => (typeof value === 'string' ? JSON.parse(value) : value);

const REVISION_SELECT = `SELECT r.id, r.business_id, r.number, r.schema_version, r.kind,
    r.source_revision_id, r.document, r.byte_size, r.created_by_user_id, r.created_at,
    u.name AS created_by_name, src.number AS source_number
  FROM storefront_revisions r
  LEFT JOIN users u ON u.id = r.created_by_user_id
  LEFT JOIN storefront_revisions src ON src.business_id = r.business_id AND src.id = r.source_revision_id`;

const shape = (row) => row && { ...row, document: parse(row.document) };

export async function findRevision(db, businessId, revisionId) {
  const [rows] = await db.execute(`${REVISION_SELECT} WHERE r.business_id = ? AND r.id = ?`, [
    businessId,
    revisionId,
  ]);
  return shape(rows[0]) ?? null;
}

export async function listRevisions(db, businessId, limit = 50) {
  const [rows] = await db.query(
    `SELECT r.id, r.number, r.kind, r.byte_size, r.created_at, u.name AS created_by_name,
            src.number AS source_number
       FROM storefront_revisions r
       LEFT JOIN users u ON u.id = r.created_by_user_id
       LEFT JOIN storefront_revisions src ON src.business_id = r.business_id AND src.id = r.source_revision_id
      WHERE r.business_id = ?
      ORDER BY r.number DESC LIMIT ?`,
    [businessId, limit],
  );
  return rows;
}

export async function insertRevision(
  conn,
  businessId,
  { kind, document, sourceRevisionId, userId, schemaVersion },
) {
  const json = JSON.stringify(document);
  const [[next]] = await conn.execute(
    'SELECT COALESCE(MAX(number), 0) + 1 AS number FROM storefront_revisions WHERE business_id = ?',
    [businessId],
  );
  const [result] = await conn.execute(
    `INSERT INTO storefront_revisions
       (business_id, number, schema_version, kind, source_revision_id, document, byte_size, created_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [
      businessId,
      next.number,
      schemaVersion,
      kind,
      sourceRevisionId ?? null,
      json,
      Buffer.byteLength(json, 'utf8'),
      userId,
    ],
  );
  return { id: String(result.insertId), number: Number(next.number) };
}

export async function insertRevisionMedia(conn, businessId, revisionId, mediaIds) {
  for (const mediaId of new Set(mediaIds)) {
    await conn.execute(
      'INSERT INTO storefront_revision_media (business_id, revision_id, media_id) VALUES (?, ?, ?)',
      [businessId, revisionId, mediaId],
    );
  }
}

export async function setDraftPointer(conn, businessId, revisionId) {
  await conn.execute('UPDATE storefronts SET draft_revision_id = ? WHERE business_id = ?', [
    revisionId,
    businessId,
  ]);
}

export async function setPublishedPointer(conn, businessId, revisionId, userId) {
  await conn.execute(
    `UPDATE storefronts
        SET published_revision_id = ?, theme_published_at = clock_timestamp(),
            theme_published_by_user_id = ?
      WHERE business_id = ?`,
    [revisionId, userId, businessId],
  );
}

// ---------------------------------------------------------------------------------------------
// Reference checks (all scoped to the store business)

export async function findOwnProducts(db, businessId, productIds) {
  if (productIds.length === 0) return [];
  const [rows] = await db.query(
    'SELECT id, name, slug, status, storefront_visible FROM products WHERE business_id = ? AND id IN (?)',
    [businessId, productIds],
  );
  return rows;
}

/** Grants to this store (never its own-SKU assignment rows). */
export async function findGrantedListings(db, businessId, listingIds) {
  if (listingIds.length === 0) return [];
  const [rows] = await db.query(
    `SELECT l.id, l.slug, l.status, l.published, p.name
       FROM store_listings l
       JOIN products p ON p.business_id = l.source_business_id AND p.id = l.product_id
      WHERE l.store_business_id = ? AND l.source_business_id <> l.store_business_id AND l.id IN (?)`,
    [businessId, listingIds],
  );
  return rows;
}

export async function findStoreCollections(db, businessId, collectionIds) {
  if (collectionIds.length === 0) return [];
  const [rows] = await db.query(
    'SELECT id, slug, name, visible FROM collections WHERE business_id = ? AND id IN (?)',
    [businessId, collectionIds],
  );
  return rows;
}

/** Page links of the store; `effective` says whether the Page may promote it right now. */
export async function findStorePageLinks(db, businessId, linkIds) {
  if (linkIds.length === 0) return [];
  const [rows] = await db.query(
    `SELECT k.id, k.ref_slug, k.status, c.display_name, ${linkIsEffective('k')} AS effective
       FROM store_page_links k
       JOIN channels c ON c.business_id = k.channel_business_id AND c.id = k.channel_id
      WHERE k.store_business_id = ? AND k.id IN (?)`,
    [businessId, linkIds],
  );
  return rows;
}

export async function findStoreMedia(db, businessId, mediaIds) {
  if (mediaIds.length === 0) return [];
  const [rows] = await db.query(
    'SELECT id, storage_key, width, height FROM media_assets WHERE business_id = ? AND id IN (?)',
    [businessId, mediaIds],
  );
  return rows;
}

// ---------------------------------------------------------------------------------------------
// Editor pickers

export async function listEditorPageLinks(db, businessId) {
  const [rows] = await db.execute(
    `SELECT k.id, k.ref_slug, c.display_name, ${linkIsEffective('k')} AS effective
       FROM store_page_links k
       JOIN channels c ON c.business_id = k.channel_business_id AND c.id = k.channel_id
      WHERE k.store_business_id = ? AND k.status = 'active'
      ORDER BY c.display_name, k.id LIMIT 50`,
    [businessId],
  );
  return rows;
}

export async function listEditorCollections(db, businessId) {
  const [rows] = await db.execute(
    'SELECT id, slug, name, visible FROM collections WHERE business_id = ? ORDER BY position, name, id LIMIT 100',
    [businessId],
  );
  return rows;
}

/** Brands of the store's own products and of the SKUs it was granted. */
export async function listEditorBrands(db, businessId) {
  const [rows] = await db.execute(
    `SELECT brand FROM products WHERE business_id = ? AND brand IS NOT NULL
     UNION
     SELECT p.brand FROM store_listings l
       JOIN products p ON p.business_id = l.source_business_id AND p.id = l.product_id
      WHERE l.store_business_id = ? AND l.source_business_id <> l.store_business_id
        AND l.status = 'active' AND p.brand IS NOT NULL
     ORDER BY brand LIMIT 100`,
    [businessId, businessId],
  );
  return rows.map((r) => r.brand);
}
