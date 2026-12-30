import { containsPattern } from '../../shared/sql.js';
import { grantIsEffective, isActiveOwner, linkIsEffective } from './listingRules.js';

/**
 * Commerce 2.2 queries. The store business always comes from the caller's membership; another
 * business (a Page's or a SKU's source) is only touched after an owner check on both sides.
 */

// ---------------------------------------------------------------------------------------------
// Ownership

export async function isOwner(db, businessId, userId) {
  const [rows] = await db.execute(
    `SELECT 1 FROM business_members m JOIN businesses b ON b.id = m.business_id AND b.status = 'active'
      WHERE m.business_id = ? AND m.user_id = ? AND m.role = 'owner' AND m.status = 'active'`,
    [businessId, userId],
  );
  return rows.length > 0;
}

/** Active businesses (other than the store) where the user is an active owner. */
export async function listOwnedBusinesses(db, userId, exceptBusinessId) {
  const [rows] = await db.execute(
    `SELECT b.id, b.name,
            (SELECT COUNT(*) FROM products p WHERE p.business_id = b.id AND p.status = 'active') AS active_products
       FROM business_members m JOIN businesses b ON b.id = m.business_id AND b.status = 'active'
      WHERE m.user_id = ? AND m.role = 'owner' AND m.status = 'active' AND b.id <> ?
      ORDER BY b.name, b.id`,
    [userId, exceptBusinessId],
  );
  return rows;
}

// ---------------------------------------------------------------------------------------------
// Page links

const LINK_SELECT = `
  SELECT k.*, c.display_name AS page_name, c.external_account_id AS page_id, c.status AS channel_status,
         cb.name AS channel_business_name, col.name AS default_collection_name,
         ${linkIsEffective('k')} AS effective,
         ${isActiveOwner('k.store_business_id', 'k.linked_by_user_id')} AS linker_owns_store,
         ${isActiveOwner('k.channel_business_id', 'k.linked_by_user_id')} AS linker_owns_page
    FROM store_page_links k
    JOIN channels c ON c.business_id = k.channel_business_id AND c.id = k.channel_id
    JOIN businesses cb ON cb.id = k.channel_business_id
    LEFT JOIN collections col ON col.business_id = k.store_business_id AND col.id = k.default_collection_id`;

export async function listPageLinks(db, storeBusinessId) {
  const [rows] = await db.execute(
    `${LINK_SELECT} WHERE k.store_business_id = ? ORDER BY k.status, c.display_name, k.id`,
    [storeBusinessId],
  );
  return rows;
}

export async function findPageLink(db, storeBusinessId, linkId, { forUpdate = false } = {}) {
  const [rows] = await db.execute(
    `${LINK_SELECT} WHERE k.store_business_id = ? AND k.id = ?${forUpdate ? ' FOR UPDATE OF k' : ''}`,
    [storeBusinessId, linkId],
  );
  return rows[0] ?? null;
}

export async function findLinkByChannel(db, storeBusinessId, channelId) {
  const [rows] = await db.execute(
    'SELECT * FROM store_page_links WHERE store_business_id = ? AND channel_id = ? FOR UPDATE',
    [storeBusinessId, channelId],
  );
  return rows[0] ?? null;
}

/** A Page link of this store, active or not, by id; locked. Used by assignments. */
export async function findLinksForStore(db, storeBusinessId, linkIds) {
  if (linkIds.length === 0) return [];
  const [rows] = await db.query(
    `SELECT k.id, k.status, ${linkIsEffective('k')} AS effective
       FROM store_page_links k WHERE k.store_business_id = ? AND k.id IN (?)`,
    [storeBusinessId, linkIds],
  );
  return rows;
}

/**
 * Pages the user could link: connected Messenger channels of businesses the user owns. A Page
 * already linked (actively) to any store is reported with that store, never hidden silently.
 */
export async function listEligibleChannels(db, userId) {
  const [rows] = await db.execute(
    `SELECT c.id, c.business_id, c.display_name, c.external_account_id, c.status,
            b.name AS business_name,
            k.store_business_id AS linked_store_id
       FROM channels c
       JOIN businesses b ON b.id = c.business_id AND b.status = 'active'
       JOIN business_members m ON m.business_id = c.business_id AND m.user_id = ?
                              AND m.role = 'owner' AND m.status = 'active'
       LEFT JOIN store_page_links k ON k.active_channel_id = c.id
      WHERE c.status = 'connected'
      ORDER BY b.name, c.display_name, c.id`,
    [userId],
  );
  return rows;
}

/** The channel with its token columns, locked for the link transaction. Any business. */
export async function findChannelForLink(db, channelId, { lock = false } = {}) {
  const [rows] = await db.execute(
    `SELECT c.*, b.name AS business_name FROM channels c
       JOIN businesses b ON b.id = c.business_id
      WHERE c.id = ?${lock ? ' FOR SHARE OF c' : ''}`,
    [channelId],
  );
  return rows[0] ?? null;
}

export async function refSlugTaken(db, storeBusinessId, refSlug, exceptLinkId = 0) {
  const [rows] = await db.execute(
    'SELECT 1 FROM store_page_links WHERE store_business_id = ? AND ref_slug = ? AND id <> ?',
    [storeBusinessId, refSlug, exceptLinkId],
  );
  return rows.length > 0;
}

export async function insertPageLink(conn, link) {
  const [result] = await conn.execute(
    `INSERT INTO store_page_links
       (store_business_id, channel_business_id, channel_id, ref_slug, default_collection_id,
        linked_by_user_id, rights_verified_at, rights_expires_at)
     VALUES (?,?,?,?,?,?,clock_timestamp(), clock_timestamp() + make_interval(days => ?)) RETURNING id`,
    [
      link.storeBusinessId,
      link.channelBusinessId,
      link.channelId,
      link.refSlug,
      link.defaultCollectionId,
      link.userId,
      link.ttlDays,
    ],
  );
  return String(result.insertId);
}

export async function reactivatePageLink(conn, storeBusinessId, linkId, link) {
  await conn.execute(
    `UPDATE store_page_links
        SET status = 'active', channel_business_id = ?, linked_by_user_id = ?,
            default_collection_id = ?, rights_verified_at = clock_timestamp(),
            rights_expires_at = clock_timestamp() + make_interval(days => ?),
            revoked_at = NULL, revoked_by_user_id = NULL
      WHERE store_business_id = ? AND id = ?`,
    [
      link.channelBusinessId,
      link.userId,
      link.defaultCollectionId,
      link.ttlDays,
      storeBusinessId,
      linkId,
    ],
  );
}

export async function refreshPageRights(conn, storeBusinessId, linkId, userId, ttlDays) {
  await conn.execute(
    `UPDATE store_page_links
        SET linked_by_user_id = ?, rights_verified_at = clock_timestamp(),
            rights_expires_at = clock_timestamp() + make_interval(days => ?)
      WHERE store_business_id = ? AND id = ? AND status = 'active'`,
    [userId, ttlDays, storeBusinessId, linkId],
  );
}

export async function setLinkDefaultCollection(conn, storeBusinessId, linkId, collectionId) {
  await conn.execute(
    'UPDATE store_page_links SET default_collection_id = ? WHERE store_business_id = ? AND id = ?',
    [collectionId, storeBusinessId, linkId],
  );
}

export async function setLinkAiWholeStore(conn, storeBusinessId, linkId, wholeStore) {
  await conn.execute(
    'UPDATE store_page_links SET ai_whole_store = ? WHERE store_business_id = ? AND id = ?',
    [Boolean(wholeStore), storeBusinessId, linkId],
  );
}

export async function revokePageLink(conn, storeBusinessId, linkId, userId) {
  await conn.execute(
    `UPDATE store_page_links SET status = 'revoked', revoked_at = clock_timestamp(), revoked_by_user_id = ?
      WHERE store_business_id = ? AND id = ? AND status = 'active'`,
    [userId, storeBusinessId, linkId],
  );
}

// ---------------------------------------------------------------------------------------------
// Collections

export async function listCollections(db, storeBusinessId) {
  const [rows] = await db.execute(
    `SELECT c.*, (SELECT COUNT(*) FROM collection_listings cl
                   WHERE cl.business_id = c.business_id AND cl.collection_id = c.id) AS item_count
       FROM collections c WHERE c.business_id = ? ORDER BY c.position, c.name, c.id`,
    [storeBusinessId],
  );
  return rows;
}

export async function findCollection(db, storeBusinessId, collectionId) {
  const [rows] = await db.execute('SELECT * FROM collections WHERE business_id = ? AND id = ?', [
    storeBusinessId,
    collectionId,
  ]);
  return rows[0] ?? null;
}

export async function findCollectionsForStore(db, storeBusinessId, collectionIds) {
  if (collectionIds.length === 0) return [];
  const [rows] = await db.query('SELECT id FROM collections WHERE business_id = ? AND id IN (?)', [
    storeBusinessId,
    collectionIds,
  ]);
  return rows;
}

export async function insertCollection(conn, storeBusinessId, input) {
  const [result] = await conn.execute(
    `INSERT INTO collections (business_id, slug, name, description, visible, position)
     VALUES (?,?,?,?,?,?) RETURNING id`,
    [
      storeBusinessId,
      input.slug,
      input.name,
      input.description ?? null,
      input.visible !== false,
      input.position ?? 0,
    ],
  );
  return String(result.insertId);
}

const COLLECTION_COLUMNS = {
  name: 'name',
  slug: 'slug',
  description: 'description',
  visible: 'visible',
  position: 'position',
};

export async function updateCollection(conn, storeBusinessId, collectionId, input) {
  const keys = Object.keys(COLLECTION_COLUMNS).filter((k) => input[k] !== undefined);
  if (keys.length === 0) return;
  const values = keys.map((k) => (k === 'visible' ? Boolean(input[k]) : input[k]));
  await conn.execute(
    `UPDATE collections SET ${keys.map((k) => `${COLLECTION_COLUMNS[k]} = ?`).join(', ')}
      WHERE business_id = ? AND id = ?`,
    [...values, storeBusinessId, collectionId],
  );
}

/** Deletes a collection; memberships go with it (FK cascade). Page defaults block deletion. */
export async function deleteCollection(conn, storeBusinessId, collectionId) {
  await conn.execute('DELETE FROM collections WHERE business_id = ? AND id = ?', [
    storeBusinessId,
    collectionId,
  ]);
}

// ---------------------------------------------------------------------------------------------
// Product families (variants of the store's own SKUs)

export async function listFamilies(db, businessId) {
  const [rows] = await db.execute(
    'SELECT * FROM product_families WHERE business_id = ? ORDER BY name, id',
    [businessId],
  );
  return rows;
}

export async function findFamily(db, businessId, familyId, { forUpdate = false } = {}) {
  const [rows] = await db.execute(
    `SELECT * FROM product_families WHERE business_id = ? AND id = ?${forUpdate ? ' FOR UPDATE' : ''}`,
    [businessId, familyId],
  );
  return rows[0] ?? null;
}

export async function listFamilyVariants(db, businessId, familyIds) {
  if (familyIds.length === 0) return [];
  const [rows] = await db.query(
    `SELECT id, family_id, sku, name, price, stock_qty, status, storefront_visible, variant_options
       FROM products WHERE business_id = ? AND family_id IN (?) AND status <> 'archived'
      ORDER BY family_id, variant_key, id`,
    [businessId, familyIds],
  );
  return rows;
}

export async function insertFamily(conn, businessId, input) {
  const [result] = await conn.execute(
    'INSERT INTO product_families (business_id, name, option_names) VALUES (?,?,?) RETURNING id',
    [businessId, input.name, JSON.stringify(input.optionNames)],
  );
  return String(result.insertId);
}

export async function updateFamily(conn, businessId, familyId, input) {
  const sets = [];
  const values = [];
  if (input.name !== undefined) {
    sets.push('name = ?');
    values.push(input.name);
  }
  if (input.optionNames !== undefined) {
    sets.push('option_names = ?');
    values.push(JSON.stringify(input.optionNames));
  }
  await conn.execute(
    `UPDATE product_families SET ${sets.join(', ')} WHERE business_id = ? AND id = ?`,
    [...values, businessId, familyId],
  );
}

export async function countFamilyProducts(db, businessId, familyId) {
  const [[row]] = await db.execute(
    'SELECT COUNT(*) AS count FROM products WHERE business_id = ? AND family_id = ?',
    [businessId, familyId],
  );
  return Number(row.count);
}

export async function deleteFamily(conn, businessId, familyId) {
  await conn.execute('DELETE FROM product_families WHERE business_id = ? AND id = ?', [
    businessId,
    familyId,
  ]);
}

export async function setProductCatalogFields(conn, businessId, productId, fields) {
  const sets = [];
  const values = [];
  for (const [key, column] of [
    ['brand', 'brand'],
    ['category', 'category'],
  ]) {
    if (fields[key] !== undefined) {
      sets.push(`${column} = ?`);
      values.push(fields[key]);
    }
  }
  if (fields.variant !== undefined) {
    sets.push('family_id = ?', 'variant_options = ?', 'variant_key = ?');
    values.push(
      fields.variant?.familyId ?? null,
      fields.variant ? JSON.stringify(fields.variant.options) : null,
      fields.variant?.key ?? null,
    );
  }
  if (sets.length === 0) return;
  await conn.execute(`UPDATE products SET ${sets.join(', ')} WHERE business_id = ? AND id = ?`, [
    ...values,
    businessId,
    productId,
  ]);
}

// ---------------------------------------------------------------------------------------------
// Listings (own SKUs: assignments only; other businesses' SKUs: the scoped grant)

export async function findListingBySku(db, storeBusinessId, sourceBusinessId, productId) {
  const [rows] = await db.execute(
    `SELECT * FROM store_listings
      WHERE store_business_id = ? AND source_business_id = ? AND product_id = ? FOR UPDATE`,
    [storeBusinessId, sourceBusinessId, productId],
  );
  return rows[0] ?? null;
}

/** Own-SKU listing row for assignments; created on first use. Returns its id. */
export async function ensureOwnListing(conn, storeBusinessId, productId) {
  await conn.execute(
    `INSERT INTO store_listings (store_business_id, source_business_id, product_id)
     VALUES (?,?,?) ON CONFLICT (store_business_id, source_business_id, product_id) DO NOTHING`,
    [storeBusinessId, storeBusinessId, productId],
  );
  const [[row]] = await conn.execute(
    'SELECT id FROM store_listings WHERE store_business_id = ? AND source_business_id = ? AND product_id = ?',
    [storeBusinessId, storeBusinessId, productId],
  );
  return String(row.id);
}

export async function insertGrant(conn, storeBusinessId, sourceBusinessId, productId, userId) {
  await conn.execute(
    `INSERT INTO store_listings (store_business_id, source_business_id, product_id, granted_by_user_id)
     VALUES (?,?,?,?)`,
    [storeBusinessId, sourceBusinessId, productId, userId],
  );
}

export async function reactivateGrant(conn, storeBusinessId, listingId, userId) {
  await conn.execute(
    `UPDATE store_listings
        SET status = 'active', granted_by_user_id = ?, revoked_at = NULL, revoked_by_user_id = NULL,
            published = FALSE, published_at = NULL
      WHERE store_business_id = ? AND id = ?`,
    [userId, storeBusinessId, listingId],
  );
}

const LISTING_SELECT = `
  SELECT l.*, p.sku, p.name, p.category, p.brand, p.price, p.stock_qty, p.status AS product_status,
         p.variant_options, sb.name AS source_name,
         ${grantIsEffective('l')} AS grant_effective,
         (SELECT m.storage_key FROM product_images pi
            JOIN media_assets m ON m.business_id = pi.business_id AND m.id = pi.media_id
           WHERE pi.business_id = p.business_id AND pi.product_id = p.id
           ORDER BY pi.position LIMIT 1) AS storage_key
    FROM store_listings l
    JOIN products p ON p.business_id = l.source_business_id AND p.id = l.product_id
    JOIN businesses sb ON sb.id = l.source_business_id`;

/** Granted (other-business) listings of the store, for the admin table. */
export async function listGrantedListings(db, storeBusinessId, { search, state, page, pageSize }) {
  const clauses = ['l.store_business_id = ?', 'l.source_business_id <> l.store_business_id'];
  const params = [storeBusinessId];
  if (state) {
    clauses.push('l.status = ?');
    params.push(state);
  }
  if (search) {
    const like = containsPattern(search);
    clauses.push('(p.name ILIKE ? OR p.sku ILIKE ? OR p.category ILIKE ? OR sb.name ILIKE ?)');
    params.push(like, like, like, like);
  }
  const where = clauses.join(' AND ');
  const [[count]] = await db.execute(
    `SELECT COUNT(*) AS count FROM store_listings l
       JOIN products p ON p.business_id = l.source_business_id AND p.id = l.product_id
       JOIN businesses sb ON sb.id = l.source_business_id
      WHERE ${where}`,
    params,
  );
  const [rows] = await db.execute(
    `${LISTING_SELECT} WHERE ${where} ORDER BY l.status, sb.name, p.name, l.id LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return { rows, total: Number(count.count) };
}

export async function findListing(db, storeBusinessId, listingId, { forUpdate = false } = {}) {
  const [rows] = await db.execute(
    `${LISTING_SELECT} WHERE l.store_business_id = ? AND l.id = ?${forUpdate ? ' FOR UPDATE OF l' : ''}`,
    [storeBusinessId, listingId],
  );
  return rows[0] ?? null;
}

/** Listing ids for own products of the store (no rows are created). */
export async function ownListingIds(db, storeBusinessId, productIds) {
  if (productIds.length === 0) return new Map();
  const [rows] = await db.query(
    `SELECT id, product_id FROM store_listings
      WHERE store_business_id = ? AND source_business_id = ? AND product_id IN (?)`,
    [storeBusinessId, storeBusinessId, productIds],
  );
  return new Map(rows.map((r) => [String(r.product_id), String(r.id)]));
}

export async function listAssignments(db, storeBusinessId, listingIds) {
  if (listingIds.length === 0) return { collections: [], pages: [] };
  const [collections] = await db.query(
    `SELECT listing_id, collection_id FROM collection_listings
      WHERE business_id = ? AND listing_id IN (?) ORDER BY collection_id`,
    [storeBusinessId, listingIds],
  );
  const [pages] = await db.query(
    `SELECT lp.listing_id, lp.link_id FROM listing_page_promotions lp
      WHERE lp.business_id = ? AND lp.listing_id IN (?) ORDER BY lp.link_id`,
    [storeBusinessId, listingIds],
  );
  return { collections, pages };
}

export async function replaceCollectionsOfListing(conn, storeBusinessId, listingId, collectionIds) {
  await conn.execute('DELETE FROM collection_listings WHERE business_id = ? AND listing_id = ?', [
    storeBusinessId,
    listingId,
  ]);
  await addCollectionsToListing(conn, storeBusinessId, listingId, collectionIds);
}

export async function addCollectionsToListing(conn, storeBusinessId, listingId, collectionIds) {
  for (const collectionId of collectionIds) {
    await conn.execute(
      `INSERT INTO collection_listings (business_id, collection_id, listing_id) VALUES (?,?,?)
       ON CONFLICT (collection_id, listing_id) DO NOTHING`,
      [storeBusinessId, collectionId, listingId],
    );
  }
}

export async function replacePagesOfListing(conn, storeBusinessId, listingId, linkIds) {
  await conn.execute(
    'DELETE FROM listing_page_promotions WHERE business_id = ? AND listing_id = ?',
    [storeBusinessId, listingId],
  );
  await addPagesToListing(conn, storeBusinessId, listingId, linkIds);
}

export async function addPagesToListing(conn, storeBusinessId, listingId, linkIds) {
  for (const linkId of linkIds) {
    await conn.execute(
      `INSERT INTO listing_page_promotions (business_id, listing_id, link_id) VALUES (?,?,?)
       ON CONFLICT (listing_id, link_id) DO NOTHING`,
      [storeBusinessId, listingId, linkId],
    );
  }
}

export async function setListingPublished(conn, storeBusinessId, listingId, { published, slug }) {
  await conn.execute(
    `UPDATE store_listings
        SET published_at = CASE WHEN ? AND published = FALSE THEN clock_timestamp()
                                WHEN ? THEN published_at END,
            slug = ?, published = ?
      WHERE store_business_id = ? AND id = ?`,
    [Boolean(published), Boolean(published), slug, Boolean(published), storeBusinessId, listingId],
  );
}

export async function revokeListing(conn, storeBusinessId, listingId, userId) {
  await conn.execute(
    `UPDATE store_listings
        SET status = 'revoked', published = FALSE, revoked_at = clock_timestamp(), revoked_by_user_id = ?
      WHERE store_business_id = ? AND id = ? AND status = 'active'`,
    [userId, storeBusinessId, listingId],
  );
}

/** Is the slug used by an own product or a granted listing of the store? */
export async function storeSlugTaken(
  db,
  storeBusinessId,
  slug,
  { exceptProductId = 0, exceptListingId = 0 } = {},
) {
  const [rows] = await db.execute(
    `SELECT 1 FROM products WHERE business_id = ? AND slug = ? AND id <> ?
     UNION ALL
     SELECT 1 FROM store_listings WHERE store_business_id = ? AND slug = ? AND id <> ?
     LIMIT 1`,
    [storeBusinessId, slug, exceptProductId, storeBusinessId, slug, exceptListingId],
  );
  return rows.length > 0;
}

// ---------------------------------------------------------------------------------------------
// Source products (another business the user owns), for choosing SKUs to grant

export async function listSourceProducts(
  db,
  storeBusinessId,
  sourceBusinessId,
  { search, page, pageSize },
) {
  const clauses = ['p.business_id = ?', "p.status <> 'archived'"];
  const params = [sourceBusinessId];
  if (search) {
    const like = containsPattern(search);
    clauses.push('(p.name ILIKE ? OR p.sku ILIKE ? OR p.category ILIKE ?)');
    params.push(like, like, like);
  }
  const where = clauses.join(' AND ');
  const [[count]] = await db.execute(
    `SELECT COUNT(*) AS count FROM products p WHERE ${where}`,
    params,
  );
  // Never the cost column: it must not cross into the selling store.
  const [rows] = await db.execute(
    `SELECT p.id, p.sku, p.name, p.category, p.brand, p.price, p.stock_qty, p.status, p.variant_options,
            l.id AS listing_id, l.status AS listing_status
       FROM products p
       LEFT JOIN store_listings l ON l.store_business_id = ? AND l.source_business_id = p.business_id
                                 AND l.product_id = p.id
      WHERE ${where}
      ORDER BY p.category, p.name, p.id
      LIMIT ? OFFSET ?`,
    [storeBusinessId, ...params, pageSize, (page - 1) * pageSize],
  );
  return { rows, total: Number(count.count) };
}

export async function lockSourceProducts(conn, sourceBusinessId, productIds) {
  const [rows] = await conn.query(
    `SELECT id, sku, name, status FROM products WHERE business_id = ? AND id IN (?) ORDER BY id FOR SHARE`,
    [sourceBusinessId, productIds],
  );
  return rows;
}
