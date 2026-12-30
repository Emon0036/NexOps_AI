import { containsPattern } from '../../shared/sql.js';
import { grantIsEffective, linkIsEffective } from './listingRules.js';
/** Storefront queries. Admin queries take the business from membership; public ones from a published slug. */

export async function findStorefront(db, businessId, { forUpdate = false } = {}) {
  const [rows] = await db.execute(
    `SELECT * FROM storefronts WHERE business_id=?${forUpdate ? ' FOR UPDATE' : ''}`,
    [businessId],
  );
  return rows[0] ?? null;
}

const SETTINGS_COLUMNS = {
  slug: 'slug',
  displayName: 'display_name',
  tagline: 'tagline',
  heroTitle: 'hero_title',
  heroBody: 'hero_body',
  accentColor: 'accent_color',
  look: 'look',
  logoMediaId: 'logo_media_id',
  heroMediaId: 'hero_media_id',
  contactEmail: 'contact_email',
  contactPhone: 'contact_phone',
  contactAddress: 'contact_address',
  shippingPolicy: 'shipping_policy',
  returnsPolicy: 'returns_policy',
  privacyPolicy: 'privacy_policy',
  freeDeliveryMin: 'free_delivery_min',
  aiChatEnabled: 'ai_chat_enabled',
  codEnabled: 'cod_enabled',
  codNote: 'cod_note',
  guestCheckout: 'guest_checkout',
  returnWindowDays: 'return_window_days',
};

const SETTINGS_KEYS = Object.keys(SETTINGS_COLUMNS);
const settingsValues = (input) => SETTINGS_KEYS.map((k) => input[k] ?? null);

// Deliberately not an upsert: ON CONFLICT would also fire on the unique slug key and
// would overwrite ANOTHER business's row. A slug clash must surface as ER_DUP_ENTRY instead.
export async function insertStorefront(db, businessId, userId, input) {
  const columns = SETTINGS_KEYS.map((k) => SETTINGS_COLUMNS[k]);
  await db.execute(
    `INSERT INTO storefronts (business_id, updated_by_user_id, ${columns.join(', ')})
     VALUES (?, ?, ${columns.map(() => '?').join(', ')})`,
    [businessId, userId, ...settingsValues(input)],
  );
}

export async function updateStorefront(db, businessId, userId, input) {
  await db.execute(
    `UPDATE storefronts
        SET updated_by_user_id = ?, ${SETTINGS_KEYS.map((k) => `${SETTINGS_COLUMNS[k]} = ?`).join(', ')}
      WHERE business_id = ?`,
    [userId, ...settingsValues(input), businessId],
  );
}

export async function setStorefrontStatus(db, businessId, status) {
  await db.execute(
    `UPDATE storefronts
        SET status = ?, published_at = CASE WHEN ? = 'published' THEN COALESCE(published_at, clock_timestamp()) ELSE published_at END
      WHERE business_id = ?`,
    [status, status, businessId],
  );
}

export async function listDeliveryOptions(db, businessId) {
  const [rows] = await db.execute(
    'SELECT * FROM storefront_delivery_options WHERE business_id=? ORDER BY position',
    [businessId],
  );
  return rows;
}

export async function replaceDeliveryOptions(db, businessId, options) {
  await db.execute('DELETE FROM storefront_delivery_options WHERE business_id=?', [businessId]);
  for (const [position, option] of options.entries()) {
    await db.execute(
      `INSERT INTO storefront_delivery_options (business_id, kind, label, fee, eta, position)
       VALUES (?,?,?,?,?,?)`,
      [businessId, option.kind, option.label, option.fee, option.eta ?? null, position],
    );
  }
}

export async function countCatalog(db, businessId) {
  const [[row]] = await db.execute(
    `SELECT SUM((status = 'active')::int) AS active,
            SUM((status = 'active' AND storefront_visible = TRUE)::int) AS visible
       FROM products WHERE business_id = ?`,
    [businessId],
  );
  return { active: Number(row.active ?? 0), visible: Number(row.visible ?? 0) };
}

// ---------------------------------------------------------------------------------------------
// Products (storefront fields only; core product fields stay in the operations module)

export async function lockProduct(conn, businessId, productId) {
  const [rows] = await conn.execute(
    'SELECT * FROM products WHERE business_id=? AND id=? FOR UPDATE',
    [businessId, productId],
  );
  return rows[0] ?? null;
}

export async function productSlugTaken(db, businessId, slug, exceptProductId) {
  const [rows] = await db.execute(
    'SELECT id FROM products WHERE business_id=? AND slug=? AND id<>? LIMIT 1',
    [businessId, slug, exceptProductId],
  );
  return rows.length > 0;
}

export async function updateProductStorefront(conn, businessId, productId, { slug, visible }) {
  // Postgres evaluates every SET right-hand side against the old row, so the publish time
  // is computed from the previous visibility before storefront_visible changes.
  await conn.execute(
    `UPDATE products
        SET storefront_published_at = CASE WHEN ? AND storefront_visible = FALSE
                                           THEN clock_timestamp()
                                           WHEN ? THEN storefront_published_at END,
            slug = ?, storefront_visible = ?
      WHERE business_id = ? AND id = ?`,
    [Boolean(visible), Boolean(visible), slug, Boolean(visible), businessId, productId],
  );
}

export async function replaceProductImages(conn, businessId, productId, images) {
  await conn.execute('DELETE FROM product_images WHERE business_id=? AND product_id=?', [
    businessId,
    productId,
  ]);
  for (const [position, image] of images.entries()) {
    await conn.execute(
      `INSERT INTO product_images (business_id, product_id, media_id, position, alt_text)
       VALUES (?,?,?,?,?)`,
      [businessId, productId, image.mediaId, position, image.alt ?? null],
    );
  }
}

/** Images (joined with media) for a set of products of one business, in display order. */
export async function listProductImages(db, businessId, productIds) {
  if (productIds.length === 0) return [];
  const [rows] = await db.query(
    `SELECT pi.product_id, pi.position, pi.alt_text, m.id AS media_id, m.storage_key, m.width, m.height
       FROM product_images pi
       JOIN media_assets m ON m.business_id = pi.business_id AND m.id = pi.media_id
      WHERE pi.business_id = ? AND pi.product_id IN (?)
      ORDER BY pi.product_id, pi.position`,
    [businessId, productIds],
  );
  return rows;
}

export async function listAdminProducts(db, businessId, { search, visibility, page, pageSize }) {
  const clauses = ['business_id = ?', "status <> 'archived'"];
  const params = [businessId];
  if (visibility)
    clauses.push(`storefront_visible = ${visibility === 'visible' ? 'TRUE' : 'FALSE'}`);
  if (search) {
    const like = containsPattern(search);
    clauses.push('(name ILIKE ? OR sku ILIKE ? OR category ILIKE ?)');
    params.push(like, like, like);
  }
  const where = clauses.join(' AND ');
  const [[count]] = await db.execute(
    `SELECT COUNT(*) AS count FROM products WHERE ${where}`,
    params,
  );
  const [rows] = await db.execute(
    `SELECT * FROM products WHERE ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return { rows, total: Number(count.count) };
}

// ---------------------------------------------------------------------------------------------
// Public (published stores of active businesses only)

export async function findPublishedStore(db, slug) {
  const [rows] = await db.execute(
    `SELECT s.*, b.name AS business_name, b.currency
       FROM storefronts s
       JOIN businesses b ON b.id = s.business_id AND b.status = 'active'
      WHERE s.slug = ? AND s.status = 'published'`,
    [slug],
  );
  return rows[0] ?? null;
}

/**
 * A store that is open, or was open once: customers keep access to the orders they placed after
 * it closes. A store that was never published stays unknown.
 */
export async function findOpenOrFormerStore(db, slug) {
  const [rows] = await db.execute(
    `SELECT s.*, b.name AS business_name, b.currency
       FROM storefronts s
       JOIN businesses b ON b.id = s.business_id AND b.status = 'active'
      WHERE s.slug = ? AND s.published_at IS NOT NULL`,
    [slug],
  );
  return rows[0] ?? null;
}

/** The member's own store for the editor preview, published or not. */
export async function findStoreForPreview(db, businessId) {
  const [rows] = await db.execute(
    `SELECT s.*, b.name AS business_name, b.currency
       FROM storefronts s JOIN businesses b ON b.id = s.business_id
      WHERE s.business_id = ?`,
    [businessId],
  );
  return rows[0] ?? null;
}

export async function findMediaForStore(db, businessId, ids) {
  const wanted = ids.filter(Boolean);
  if (wanted.length === 0) return [];
  const [rows] = await db.query(
    'SELECT id, storage_key, width, height FROM media_assets WHERE business_id=? AND id IN (?)',
    [businessId, wanted],
  );
  return rows;
}

// Commerce 2.2: the public catalog of a store is its own visible products plus the published
// listings it was granted by other businesses of the same owner (still owned and stocked there).
// Both halves share the same filters; the grant half also re-checks the grant on every request.

/** Builds both halves' WHERE clauses for the public filters. */
function publicHalves(
  businessId,
  { search, category, slugs, collection, ref: pageRef, brand, maxPrice, inStock, keys },
) {
  const own = {
    clauses: ['p.business_id = ?', 'p.storefront_visible = TRUE', "p.status = 'active'"],
    params: [businessId],
  };
  const granted = {
    clauses: [
      'l.store_business_id = ?',
      'l.published = TRUE',
      "p.status = 'active'",
      grantIsEffective('l'),
    ],
    params: [businessId],
  };
  const both = (clause, ...values) => {
    own.clauses.push(clause);
    own.params.push(...values);
    granted.clauses.push(clause);
    granted.params.push(...values);
  };
  if (slugs?.length) {
    const marks = slugs.map(() => '?').join(', ');
    own.clauses.push(`p.slug IN (${marks})`);
    own.params.push(...slugs);
    granted.clauses.push(`l.slug IN (${marks})`);
    granted.params.push(...slugs);
  }
  if (category) both('p.category = ?', category);
  if (brand) both('p.brand = ?', brand);
  if (maxPrice !== undefined) both('p.price <= ?', maxPrice);
  if (inStock) both('p.stock_qty > 0');
  // Editor-selected items: own SKUs by product ID, granted SKUs by listing ID (E01B).
  if (keys) {
    const list = (values) => (values.length ? values.map(() => '?').join(', ') : 'NULL');
    own.clauses.push(`p.id IN (${list(keys.productIds)})`);
    own.params.push(...keys.productIds);
    granted.clauses.push(`l.id IN (${list(keys.listingIds)})`);
    granted.params.push(...keys.listingIds);
  }
  if (search) {
    const like = containsPattern(search);
    both('(p.name ILIKE ? OR p.category ILIKE ? OR p.brand ILIKE ?)', like, like, like);
  }
  // Own SKUs join their (assignment-only) listing row; granted SKUs use the grant row itself.
  const ownListing = `SELECT ol.id FROM store_listings ol
      WHERE ol.store_business_id = p.business_id AND ol.source_business_id = p.business_id
        AND ol.product_id = p.id`;
  if (collection) {
    const inCollection = (listingExpr) => `EXISTS (
      SELECT 1 FROM collection_listings cl
        JOIN collections c ON c.business_id = cl.business_id AND c.id = cl.collection_id AND c.visible = TRUE
       WHERE cl.business_id = ? AND cl.listing_id IN (${listingExpr}) AND c.slug = ?)`;
    own.clauses.push(inCollection(ownListing));
    own.params.push(businessId, collection);
    granted.clauses.push(inCollection('l.id'));
    granted.params.push(businessId, collection);
  }
  if (pageRef) {
    const promoted = (listingExpr) => `EXISTS (
      SELECT 1 FROM listing_page_promotions lp
        JOIN store_page_links k ON k.store_business_id = lp.business_id AND k.id = lp.link_id
       WHERE lp.business_id = ? AND lp.listing_id IN (${listingExpr}) AND k.ref_slug = ?
         AND ${linkIsEffective('k')})`;
    own.clauses.push(promoted(ownListing));
    own.params.push(businessId, pageRef);
    granted.clauses.push(promoted('l.id'));
    granted.params.push(businessId, pageRef);
  }
  return { own, granted };
}

const PUBLIC_COLUMNS = `p.id, p.name, p.category, p.brand, p.price, p.stock_qty, p.family_id,
  p.variant_options, p.business_id AS source_id`;
const GRANTED_FROM = `store_listings l
  JOIN products p ON p.business_id = l.source_business_id AND p.id = l.product_id`;

const PUBLIC_ORDER = {
  newest: (x) => `${x}published_at DESC, ${x}source_id DESC, ${x}id DESC`,
  price_asc: (x) => `${x}price ASC, ${x}source_id ASC, ${x}id ASC`,
  price_desc: (x) => `${x}price DESC, ${x}source_id DESC, ${x}id DESC`,
  name: (x) => `${x}name ASC, ${x}source_id ASC, ${x}id ASC`,
};

// The same orders inside one half, written on its own columns so an index can serve them. The
// source is constant for own items, and must stay a tie-breaker for shared ones.
const OWN_ORDER = {
  newest: 'p.storefront_published_at DESC, p.id DESC',
  price_asc: 'p.price ASC, p.id ASC',
  price_desc: 'p.price DESC, p.id DESC',
  name: 'p.name ASC, p.id ASC',
};
const GRANTED_ORDER = {
  newest: 'l.published_at DESC, p.business_id DESC, p.id DESC',
  price_asc: 'p.price ASC, p.business_id ASC, p.id ASC',
  price_desc: 'p.price DESC, p.business_id DESC, p.id DESC',
  name: 'p.name ASC, p.business_id ASC, p.id ASC',
};

const PUBLISHED_REVIEWS = `r.business_id = ? AND r.source_business_id = x.source_id
  AND r.product_id = x.id AND r.status = 'published'`;

export async function listPublicProducts(db, businessId, query) {
  const { own, granted } = publicHalves(businessId, query);
  const ownWhere = own.clauses.join(' AND ');
  const grantedWhere = granted.clauses.join(' AND ');
  const [[count]] = await db.execute(
    `SELECT (SELECT COUNT(*) FROM products p WHERE ${ownWhere})
          + (SELECT COUNT(*) FROM ${GRANTED_FROM} WHERE ${grantedWhere}) AS count`,
    [...own.params, ...granted.params],
  );
  const order = PUBLIC_ORDER[query.sort] ?? PUBLIC_ORDER.newest;
  // Pick the page first, then attach cover image and family. Each half stops at the rows this
  // page could need, so a large store reads its index only that far (E08 measurement).
  const upTo = query.page * query.pageSize;
  const [rows] = await db.execute(
    `SELECT x.*, pi.alt_text, m.id AS media_id, m.storage_key, m.width, m.height,
            f.name AS family_name,
            (SELECT COUNT(*) FROM product_reviews r WHERE ${PUBLISHED_REVIEWS}) AS rating_count,
            (SELECT AVG(r.rating) FROM product_reviews r WHERE ${PUBLISHED_REVIEWS}) AS rating_average
       FROM ((SELECT ${PUBLIC_COLUMNS}, p.slug, p.storefront_published_at AS published_at, 1 AS own,
                     NULL AS listing_id
                FROM products p WHERE ${ownWhere}
               ORDER BY ${OWN_ORDER[query.sort] ?? OWN_ORDER.newest} LIMIT ?)
             UNION ALL
             (SELECT ${PUBLIC_COLUMNS}, l.slug, l.published_at, 0 AS own, l.id AS listing_id
                FROM ${GRANTED_FROM} WHERE ${grantedWhere}
               ORDER BY ${GRANTED_ORDER[query.sort] ?? GRANTED_ORDER.newest} LIMIT ?)
             ORDER BY ${order('')}
             LIMIT ? OFFSET ?) x
       LEFT JOIN product_images pi
              ON pi.business_id = x.source_id AND pi.product_id = x.id AND pi.position = 0
       LEFT JOIN media_assets m ON m.business_id = pi.business_id AND m.id = pi.media_id
       LEFT JOIN product_families f ON f.business_id = x.source_id AND f.id = x.family_id
      ORDER BY ${order('x.')}`,
    [
      businessId,
      businessId,
      ...own.params,
      upTo,
      ...granted.params,
      upTo,
      query.pageSize,
      (query.page - 1) * query.pageSize,
    ],
  );
  return { rows, total: Number(count.count) };
}

/**
 * What an assistant may know about this store's items: the same public catalog (own visible SKUs
 * plus effective, published grants), with the description and only in or out of stock. An item
 * priced in another currency is left out, as at checkout. Never cost, exact stock or source.
 * @param {{ limit: number, slugs?: string[], ref?: string, maxPrice?: number }} query
 */
export async function listAssistantProducts(db, businessId, { limit, ...query }) {
  const { own, granted } = publicHalves(businessId, query);
  const columns = `p.id, p.business_id AS source_id, p.name, p.category, p.brand, p.description,
    p.price, p.stock_qty > 0 AS in_stock, p.variant_options`;
  const [rows] = await db.execute(
    `SELECT x.slug, x.name, x.category, x.brand, x.description, x.price, x.in_stock,
            x.variant_options, pi.alt_text, m.storage_key, m.width, m.height
       FROM ((SELECT ${columns}, p.slug, p.storefront_published_at AS published_at
                FROM products p WHERE ${own.clauses.join(' AND ')})
             UNION ALL
             (SELECT ${columns}, l.slug, l.published_at
                FROM ${GRANTED_FROM}
                JOIN businesses store_b ON store_b.id = l.store_business_id
                JOIN businesses source_b ON source_b.id = l.source_business_id
                                        AND source_b.currency = store_b.currency
               WHERE ${granted.clauses.join(' AND ')})
             ORDER BY ${PUBLIC_ORDER.newest('')}
             LIMIT ?) x
       LEFT JOIN product_images pi
              ON pi.business_id = x.source_id AND pi.product_id = x.id AND pi.position = 0
       LEFT JOIN media_assets m ON m.business_id = pi.business_id AND m.id = pi.media_id
      ORDER BY ${PUBLIC_ORDER.newest('x.')}`,
    [...own.params, ...granted.params, String(limit)],
  );
  return rows;
}

export async function listPublicCategories(db, businessId) {
  const { own, granted } = publicHalves(businessId, {});
  const [rows] = await db.execute(
    `SELECT category FROM products p WHERE ${own.clauses.join(' AND ')} AND p.category IS NOT NULL
     UNION
     SELECT p.category FROM ${GRANTED_FROM} WHERE ${granted.clauses.join(' AND ')} AND p.category IS NOT NULL
     ORDER BY category LIMIT 50`,
    [...own.params, ...granted.params],
  );
  return rows.map((r) => r.category);
}

/**
 * What the filter panel can offer: every category and brand with its item count, the highest
 * price, and the newest photo of each category for the home tiles.
 */
export async function listPublicFacets(db, businessId) {
  const { own, granted } = publicHalves(businessId, {});
  const items = (columns, grantedColumns = columns) => `(SELECT ${columns}
      FROM products p WHERE ${own.clauses.join(' AND ')}
    UNION ALL
    SELECT ${grantedColumns} FROM ${GRANTED_FROM} WHERE ${granted.clauses.join(' AND ')})`;
  const params = [...own.params, ...granted.params];
  const [[groups], [photos]] = await Promise.all([
    db.execute(
      `SELECT x.category, x.brand, COUNT(*) AS items, MAX(x.price) AS max_price
         FROM ${items('p.category, p.brand, p.price')} x
        GROUP BY x.category, x.brand`,
      params,
    ),
    db.execute(
      `SELECT category, storage_key, width, height
         FROM (SELECT x.category, m.storage_key, m.width, m.height,
                      ROW_NUMBER() OVER (PARTITION BY x.category
                        ORDER BY x.published_at DESC, x.source_id DESC, x.id DESC) AS n
                 FROM ${items(
                   'p.id, p.category, p.business_id AS source_id, p.storefront_published_at AS published_at',
                   'p.id, p.category, p.business_id AS source_id, l.published_at',
                 )} x
                 JOIN product_images pi
                   ON pi.business_id = x.source_id AND pi.product_id = x.id AND pi.position = 0
                 JOIN media_assets m ON m.business_id = pi.business_id AND m.id = pi.media_id
                WHERE x.category IS NOT NULL) newest
        WHERE n = 1`,
      params,
    ),
  ]);
  return { groups, photos };
}

const DETAIL_COLUMNS = `p.id, p.sku, p.name, p.category, p.brand, p.description, p.price, p.stock_qty,
  p.family_id, p.variant_options, p.business_id AS source_id`;

/** A product shown by this store under the slug: an own visible SKU or a published grant. */
export async function findPublicProduct(db, businessId, productSlug) {
  const [own] = await db.execute(
    `SELECT ${DETAIL_COLUMNS}, p.slug, 1 AS own FROM products p
      WHERE p.business_id = ? AND p.slug = ? AND p.storefront_visible = TRUE AND p.status = 'active'`,
    [businessId, productSlug],
  );
  if (own[0]) return own[0];
  const [granted] = await db.execute(
    `SELECT ${DETAIL_COLUMNS}, l.slug, 0 AS own FROM ${GRANTED_FROM}
      WHERE l.store_business_id = ? AND l.slug = ? AND l.published = TRUE AND p.status = 'active'
        AND ${grantIsEffective('l')}`,
    [businessId, productSlug],
  );
  return granted[0] ?? null;
}

/** The family's SKUs that this store currently shows (same source business as the product). */
export async function listPublicVariants(db, businessId, product) {
  if (!product.family_id) return { family: null, variants: [] };
  const [[family]] = await db.execute(
    'SELECT name, option_names FROM product_families WHERE business_id = ? AND id = ?',
    [product.source_id, product.family_id],
  );
  const [rows] =
    String(product.source_id) === String(businessId)
      ? await db.execute(
          `SELECT p.id, p.slug, p.price, p.stock_qty, p.variant_options, 1 AS own FROM products p
            WHERE p.business_id = ? AND p.family_id = ? AND p.storefront_visible = TRUE
              AND p.status = 'active'
            ORDER BY p.variant_key, p.id`,
          [businessId, product.family_id],
        )
      : await db.execute(
          `SELECT p.id, l.slug, p.price, p.stock_qty, p.variant_options, 0 AS own FROM ${GRANTED_FROM}
            WHERE l.store_business_id = ? AND l.source_business_id = ? AND p.family_id = ?
              AND l.published = TRUE AND p.status = 'active' AND ${grantIsEffective('l')}
            ORDER BY p.variant_key, p.id`,
          [businessId, product.source_id, product.family_id],
        );
  return { family, variants: rows };
}

export async function listPublicCollections(db, businessId) {
  const [rows] = await db.execute(
    `SELECT slug, name, description FROM collections
      WHERE business_id = ? AND visible = TRUE ORDER BY position, name, id LIMIT 50`,
    [businessId],
  );
  return rows;
}

/** Pages currently promoting the store (effective links only), with their landing collection. */
export async function listPublicPages(db, businessId) {
  const [rows] = await db.execute(
    `SELECT k.ref_slug, c.display_name, col.slug AS collection_slug
       FROM store_page_links k
       JOIN channels c ON c.business_id = k.channel_business_id AND c.id = k.channel_id
       LEFT JOIN collections col ON col.business_id = k.store_business_id
                                AND col.id = k.default_collection_id AND col.visible = TRUE
      WHERE k.store_business_id = ? AND ${linkIsEffective('k')}
      ORDER BY c.display_name, k.id LIMIT 20`,
    [businessId],
  );
  return rows;
}
