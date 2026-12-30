import { withTransaction } from '../../db/pool.js';
import { accentTextColor, contrastRatio } from './color.js';
import { AppError } from '../../shared/errors.js';
import { insertAuditLog } from '../audit/audit.repository.js';
import { findMediaByIds } from '../media/media.repository.js';
import { adminMediaUrl } from '../media/media.service.js';
import { findProduct } from '../operations/operations.repository.js';
import { publishedContentKinds } from '../storeContent/content.repository.js';
import { applyProductSharedFields, ownAssignments } from './shared.service.js';
import { storeSlugTaken } from './shared.repository.js';
import * as repo from './storefront.repository.js';
import { catalogItem, parseJson, publicImage } from './publicShapes.js';
import { assertReferences, resolvePublishedTheme, resolveTheme } from './theme.service.js';
import { normalizeSlug, RESERVED_STORE_SLUGS } from './storefront.schemas.js';

const notFound = () => new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');
const storeNotFound = () => new AppError(404, 'STORE_NOT_FOUND', 'This store is not available.');

export { accentTextColor, contrastRatio } from './color.js';

// ---------------------------------------------------------------------------------------------
// Admin

function deliveryShape(row) {
  return { id: String(row.id), kind: row.kind, label: row.label, fee: row.fee, eta: row.eta };
}

function adminSettingsShape(row, options, businessId) {
  const media = (id) => (id ? { id: String(id), url: adminMediaUrl(businessId, id) } : null);
  return {
    slug: row.slug,
    status: row.status,
    publishedAt: row.published_at ? row.published_at.toISOString() : null,
    displayName: row.display_name,
    tagline: row.tagline,
    heroTitle: row.hero_title,
    heroBody: row.hero_body,
    accentColor: row.accent_color,
    look: row.look,
    accentText: accentTextColor(row.accent_color),
    accentContrastOnWhite: Math.round(contrastRatio(row.accent_color, '#ffffff') * 100) / 100,
    logo: media(row.logo_media_id),
    hero: media(row.hero_media_id),
    contactEmail: row.contact_email,
    contactPhone: row.contact_phone,
    contactAddress: row.contact_address,
    shippingPolicy: row.shipping_policy,
    returnsPolicy: row.returns_policy,
    privacyPolicy: row.privacy_policy,
    freeDeliveryMin: row.free_delivery_min,
    deliveryOptions: options.map(deliveryShape),
    aiChatEnabled: Boolean(row.ai_chat_enabled),
    codEnabled: Boolean(row.cod_enabled),
    codNote: row.cod_note,
    guestCheckout: Boolean(row.guest_checkout),
    returnWindowDays: Number(row.return_window_days),
    updatedAt: row.updated_at.toISOString(),
  };
}

async function findBusiness(db, businessId) {
  const [rows] = await db.execute('SELECT name, currency FROM businesses WHERE id=?', [businessId]);
  return rows[0];
}

export async function getAdminStorefront(db, m) {
  const [row, options, business, catalog] = await Promise.all([
    repo.findStorefront(db, m.businessId),
    repo.listDeliveryOptions(db, m.businessId),
    findBusiness(db, m.businessId),
    repo.countCatalog(db, m.businessId),
  ]);
  const suggested = normalizeSlug(business.name).slice(0, 48).replace(/-+$/, '');
  return {
    storefront: row ? adminSettingsShape(row, options, m.businessId) : null,
    suggestion: {
      slug: suggested.length >= 3 && !RESERVED_STORE_SLUGS.has(suggested) ? suggested : '',
      displayName: business.name,
    },
    currency: business.currency,
    catalog,
  };
}

async function assertOwnMedia(conn, businessId, ids) {
  const wanted = [...new Set(ids.filter(Boolean))];
  const found = await findMediaByIds(conn, businessId, wanted);
  if (found.length !== wanted.length) {
    throw new AppError(422, 'MEDIA_NOT_FOUND', 'One of the selected images no longer exists.');
  }
}

export async function saveSettings(db, m, actor, input) {
  await withTransaction(db, async (conn) => {
    const existing = await repo.findStorefront(conn, m.businessId, { forUpdate: true });
    await assertOwnMedia(conn, m.businessId, [input.logoMediaId, input.heroMediaId]);
    try {
      const values = {
        ...input,
        aiChatEnabled: Boolean(input.aiChatEnabled),
        codEnabled: Boolean(input.codEnabled),
        guestCheckout: Boolean(input.guestCheckout),
      };
      if (existing) await repo.updateStorefront(conn, m.businessId, actor.userId, values);
      else await repo.insertStorefront(conn, m.businessId, actor.userId, values);
    } catch (error) {
      if (error?.code === 'ER_DUP_ENTRY') {
        throw new AppError(409, 'SLUG_TAKEN', 'This store address is already taken.', {
          issues: [{ location: 'body', path: 'slug', message: 'This address is already taken.' }],
        });
      }
      throw error;
    }
    await repo.replaceDeliveryOptions(conn, m.businessId, input.deliveryOptions);
    await insertAuditLog(conn, {
      action: existing ? 'storefront.updated' : 'storefront.created',
      resourceType: 'storefront',
      resourceId: m.businessId,
      businessId: m.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: {
        slug: input.slug,
        slugChanged: existing ? existing.slug !== input.slug : true,
        aiChatEnabled: input.aiChatEnabled,
        codEnabled: input.codEnabled,
        guestCheckout: input.guestCheckout,
        returnWindowDays: input.returnWindowDays,
      },
    });
  });
  return getAdminStorefront(db, m);
}

export async function setStatus(db, m, actor, status) {
  await withTransaction(db, async (conn) => {
    const row = await repo.findStorefront(conn, m.businessId, { forUpdate: true });
    if (!row) {
      throw new AppError(409, 'STOREFRONT_NOT_CONFIGURED', 'Save the store settings first.');
    }
    if (row.status === status) return;
    if (status === 'published') {
      const options = await repo.listDeliveryOptions(conn, m.businessId);
      if (options.length === 0) {
        throw new AppError(
          409,
          'DELIVERY_REQUIRED',
          'Add at least one delivery option before publishing.',
        );
      }
    }
    await repo.setStorefrontStatus(conn, m.businessId, status);
    await insertAuditLog(conn, {
      action: status === 'published' ? 'storefront.published' : 'storefront.unpublished',
      resourceType: 'storefront',
      resourceId: m.businessId,
      businessId: m.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { slug: row.slug },
    });
  });
  return getAdminStorefront(db, m);
}

function imagesByProduct(rows, url) {
  const map = new Map();
  for (const r of rows) {
    const key = String(r.product_id);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({
      mediaId: String(r.media_id),
      url: url(r),
      alt: r.alt_text,
      width: Number(r.width),
      height: Number(r.height),
    });
  }
  return map;
}

function adminProductShape(row, images, assignments) {
  return {
    id: String(row.id),
    name: row.name,
    sku: row.sku,
    category: row.category,
    brand: row.brand ?? null,
    variant: row.family_id
      ? { familyId: String(row.family_id), options: parseJson(row.variant_options) }
      : null,
    collectionIds: assignments?.collectionIds ?? [],
    pageLinkIds: assignments?.pageLinkIds ?? [],
    price: row.price,
    stockQty: Number(row.stock_qty),
    status: row.status,
    slug: row.slug,
    visible: Boolean(row.storefront_visible),
    publishedAt: row.storefront_published_at ? row.storefront_published_at.toISOString() : null,
    images: images ?? [],
  };
}

export async function listAdminProducts(db, m, query) {
  const { rows, total } = await repo.listAdminProducts(db, m.businessId, query);
  const images = imagesByProduct(
    await repo.listProductImages(
      db,
      m.businessId,
      rows.map((r) => String(r.id)),
    ),
    (r) => adminMediaUrl(m.businessId, r.media_id),
  );
  const assignments = await ownAssignments(
    db,
    m.businessId,
    rows.map((r) => String(r.id)),
  );
  return {
    items: rows.map((r) =>
      adminProductShape(r, images.get(String(r.id)), assignments.get(String(r.id))),
    ),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

/** A free slug for a product: from its name, then its SKU, then its ID. */
async function generateProductSlug(conn, businessId, product) {
  const base =
    normalizeSlug(product.name).slice(0, 150).replace(/-+$/, '') ||
    normalizeSlug(product.sku).slice(0, 150).replace(/-+$/, '') ||
    `item-${product.id}`;
  for (let n = 1; n <= 50; n += 1) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    if (!(await storeSlugTaken(conn, businessId, candidate, { exceptProductId: product.id }))) {
      return candidate;
    }
  }
  return `${base}-${product.id}`;
}

export async function updateProductStorefront(db, m, actor, productId, input) {
  await withTransaction(db, async (conn) => {
    const product = await repo.lockProduct(conn, m.businessId, productId);
    if (!product) throw notFound();
    const visible = input.visible ?? Boolean(product.storefront_visible);
    if (visible && product.status !== 'active') {
      throw new AppError(
        409,
        'PRODUCT_NOT_ACTIVE',
        'Only active products can be shown in the store. Activate it first.',
      );
    }
    let slug = input.slug ?? product.slug;
    if (
      input.slug &&
      (await storeSlugTaken(conn, m.businessId, input.slug, { exceptProductId: productId }))
    ) {
      throw new AppError(409, 'SLUG_TAKEN', 'Another product already uses this address.', {
        issues: [{ location: 'body', path: 'slug', message: 'This address is already taken.' }],
      });
    }
    if (visible && !slug) slug = await generateProductSlug(conn, m.businessId, product);

    try {
      await repo.updateProductStorefront(conn, m.businessId, productId, { slug, visible });
    } catch (error) {
      if (error?.code === 'ER_DUP_ENTRY') {
        throw new AppError(409, 'SLUG_TAKEN', 'Another product already uses this address.');
      }
      throw error;
    }
    if (input.images) {
      await assertOwnMedia(
        conn,
        m.businessId,
        input.images.map((i) => i.mediaId),
      );
      await repo.replaceProductImages(conn, m.businessId, productId, input.images);
    }
    await applyProductSharedFields(conn, m, productId, input);
    await insertAuditLog(conn, {
      action: 'storefront.product_updated',
      resourceType: 'product',
      resourceId: productId,
      businessId: m.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: {
        visible,
        slug,
        ...(input.images ? { images: input.images.length } : {}),
        fields: Object.keys(input).join(','),
      },
    });
  });
  const row = await findProduct(db, m.businessId, productId);
  const images = imagesByProduct(await repo.listProductImages(db, m.businessId, [productId]), (r) =>
    adminMediaUrl(m.businessId, r.media_id),
  );
  const assignments = await ownAssignments(db, m.businessId, [String(productId)]);
  return adminProductShape(row, images.get(String(productId)), assignments.get(String(productId)));
}

// ---------------------------------------------------------------------------------------------
// Public: strict DTOs. Never cost, exact stock, internal IDs of products, notes or member data.

async function requirePublishedStore(db, slug) {
  const store = await repo.findPublishedStore(db, slug);
  if (!store) throw storeNotFound();
  return store;
}

/**
 * The store document for the public renderer: settings, catalog navigation and, once the owner
 * has published one, the resolved theme. The editor preview builds the same shape from a draft
 * (with private image URLs), so both render through one renderer.
 */
async function buildStoreDto(db, store, { theme, preview = false }) {
  const [options, media, categories, collections, pages, content] = await Promise.all([
    repo.listDeliveryOptions(db, store.business_id),
    repo.findMediaForStore(db, store.business_id, [store.logo_media_id, store.hero_media_id]),
    repo.listPublicCategories(db, store.business_id),
    repo.listPublicCollections(db, store.business_id),
    repo.listPublicPages(db, store.business_id),
    publishedContentKinds(db, store.business_id),
  ]);
  const byId = new Map(media.map((r) => [String(r.id), r]));
  const image = (id) => {
    const row = id ? byId.get(String(id)) : null;
    if (!row) return null;
    return preview
      ? {
          url: adminMediaUrl(store.business_id, row.id),
          alt: null,
          width: Number(row.width),
          height: Number(row.height),
        }
      : publicImage(row);
  };
  const name = theme?.brand.name || store.display_name || store.business_name;
  const logo = theme?.brand.logo ?? image(store.logo_media_id);
  const contactOverride = theme?.content.contact ?? {};
  return {
    store: {
      slug: store.slug,
      name,
      tagline: store.tagline,
      heroTitle: store.hero_title,
      heroBody: store.hero_body,
      accentColor: theme ? theme.tokens.light.accent : store.accent_color,
      look: theme ? 'themed' : store.look,
      accentText: theme ? theme.tokens.light.accentText : accentTextColor(store.accent_color),
      logo: logo && { ...logo, alt: name },
      hero: image(store.hero_media_id) && { ...image(store.hero_media_id), alt: '' },
      contact: {
        email: contactOverride.email || store.contact_email,
        phone: contactOverride.phone || store.contact_phone,
        address: contactOverride.address || store.contact_address,
      },
      policies: {
        shipping: store.shipping_policy,
        returns: store.returns_policy,
        privacy: store.privacy_policy,
      },
      delivery: {
        options: options.map(deliveryShape),
        freeDeliveryMin: store.free_delivery_min,
      },
      currency: store.currency,
      aiChatEnabled: Boolean(store.ai_chat_enabled),
      // Online payment stays off: no approved payment gateway is connected (see RUNBOOK).
      payment: {
        cod: { enabled: Boolean(store.cod_enabled), note: store.cod_note },
        online: { enabled: false },
      },
      checkout: { guest: Boolean(store.guest_checkout) },
      // Which content pages have something published, so navigation never leads to nothing.
      content,
      categories,
      collections: collections.map((c) => ({
        slug: c.slug,
        name: c.name,
        description: c.description,
      })),
      // Facebook Pages that promote this store; ref is the public referral key, not an id.
      pages: pages.map((p) => ({
        ref: p.ref_slug,
        name: p.display_name,
        collection: p.collection_slug ?? null,
      })),
      // Commerce 2.2 E01B: the published theme (null keeps the original look).
      theme,
      ...(preview ? { preview: true } : {}),
    },
  };
}

export async function getPublicStore(db, slug, { ref = null } = {}) {
  const store = await requirePublishedStore(db, slug);
  const theme = await resolvePublishedTheme(db, store, { ref });
  return buildStoreDto(db, store, { theme });
}

/** Authenticated preview of an unsaved or draft theme, also for stores not yet published. */
export async function getPreviewStore(db, m, { document, ref }) {
  const store = await repo.findStoreForPreview(db, m.businessId);
  if (!store) {
    throw new AppError(409, 'STOREFRONT_NOT_CONFIGURED', 'Save the store settings first.');
  }
  await assertReferences(db, m.businessId, document);
  const theme = await resolveTheme(
    db,
    { businessId: m.businessId, currency: store.currency, ref, preview: true },
    document,
  );
  return buildStoreDto(db, store, { theme, preview: true });
}

export async function listPublicCatalog(db, slug, rawQuery) {
  const store = await requirePublishedStore(db, slug);
  // A cart lookup returns every requested item on one page.
  const query = rawQuery.slugs
    ? { ...rawQuery, page: 1, pageSize: rawQuery.slugs.length }
    : rawQuery;
  const { rows, total } = await repo.listPublicProducts(db, store.business_id, query);
  return {
    items: rows.map((r) => catalogItem(r, store.currency)),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

const MAX_FACETS = 50;

/** Filter choices for the listing and a photo per category for the home tiles. */
export async function getPublicFacets(db, slug) {
  const store = await requirePublishedStore(db, slug);
  const { groups, photos } = await repo.listPublicFacets(db, store.business_id);
  const totals = { category: new Map(), brand: new Map() };
  let maxPrice = 0;
  for (const row of groups) {
    maxPrice = Math.max(maxPrice, Number(row.max_price));
    for (const key of ['category', 'brand']) {
      if (row[key]) totals[key].set(row[key], (totals[key].get(row[key]) ?? 0) + Number(row.items));
    }
  }
  const image = new Map(photos.map((row) => [row.category, publicImage(row)]));
  const list = (map) =>
    [...map]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, MAX_FACETS);
  return {
    categories: list(totals.category).map((c) => ({ ...c, image: image.get(c.name) ?? null })),
    brands: list(totals.brand),
    maxPrice: maxPrice.toFixed(2),
  };
}

export async function getPublicProduct(db, slug, productSlug) {
  const store = await requirePublishedStore(db, slug);
  const product = await repo.findPublicProduct(db, store.business_id, productSlug);
  if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'This product is not available.');
  // Photos and variants belong to the business that owns the SKU's stock.
  const [images, { family, variants }] = await Promise.all([
    repo.listProductImages(db, product.source_id, [String(product.id)]),
    repo.listPublicVariants(db, store.business_id, product),
  ]);
  return {
    product: {
      slug: product.slug,
      sku: product.sku,
      name: product.name,
      category: product.category,
      brand: product.brand,
      description: product.description,
      price: product.price,
      currency: store.currency,
      inStock: Number(product.stock_qty) > 0,

      images: images.map(publicImage),
      options: parseJson(product.variant_options),
      family: family
        ? {
            name: family.name,
            optionNames: parseJson(family.option_names),
            variants: variants.map((v) => ({
              slug: v.slug,
              options: parseJson(v.variant_options),
              price: v.price,
              inStock: Number(v.stock_qty) > 0,
            })),
          }
        : null,
    },
  };
}
