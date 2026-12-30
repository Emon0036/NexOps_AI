import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../shared/errors.js';
import { insertAuditLog } from '../audit/audit.repository.js';
import { adminMediaUrl, publicMediaUrl } from '../media/media.service.js';
import { catalogItem, publicImage } from './publicShapes.js';
import * as storeRepo from './storefront.repository.js';
import * as repo from './theme.repository.js';
import {
  BENEFIT_ICONS,
  BUTTON_SHAPES,
  COLOR_MODES,
  DENSITIES,
  FOCUS_POINTS,
  LOCALES,
  MAX_DOCUMENT_BYTES,
  PHOTO_CROPS,
  PRESET,
  SECTION_TYPES,
  SPACING,
  THEME_FONTS,
  THEME_SCHEMA_VERSION,
  defaultDocument,
  listReferences,
  resolveTokens,
  sectionTemplates,
  themeDocumentSchema,
  upgradeDocument,
} from './theme.schema.js';
import { runningOffers } from '../promotions/promotions.service.js';
import { latestReviews, reviewShape } from '../storeContent/content.repository.js';

/**
 * Commerce 2.2 E01B store editor. One draft pointer and one published pointer per store; every
 * save, restore and reset is a new immutable revision. Editors (owners and managers) save
 * drafts; only owners publish. A save or publish must name the draft it was based on, so a
 * second editor's stale save is refused instead of silently overwriting the first.
 */

const notConfigured = () =>
  new AppError(409, 'STOREFRONT_NOT_CONFIGURED', 'Save the store settings first.');
const notFound = () => new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');

/** Blocks that later phases wire up; the editor lists them as coming, not addable. */
export const PLANNED_SECTIONS = [];

function revisionMeta(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    number: Number(row.number),
    kind: row.kind,
    sourceNumber: row.source_number === null ? null : Number(row.source_number),
    createdAt: row.created_at.toISOString(),
    createdBy: row.created_by_name ?? null,
  };
}

function staleDraft(current) {
  return new AppError(
    409,
    'STALE_DRAFT',
    current
      ? `Someone saved a newer draft (version ${current.number}${current.createdBy ? ` by ${current.createdBy}` : ''}). Reload it before saving again.`
      : 'The draft changed. Reload it before saving again.',
    { current },
  );
}

async function assertBase(conn, businessId, store, baseRevisionId) {
  const current = store.draft_revision_id === null ? null : String(store.draft_revision_id);
  if (current !== (baseRevisionId ?? null)) {
    const row = current ? await repo.findRevision(conn, businessId, current) : null;
    throw staleDraft(revisionMeta(row));
  }
}

function assertSize(document) {
  const bytes = Buffer.byteLength(JSON.stringify(document), 'utf8');
  if (bytes > MAX_DOCUMENT_BYTES) {
    throw new AppError(
      422,
      'DOCUMENT_TOO_LARGE',
      'The theme is too large. Remove some sections or text.',
      {
        bytes,
        maxBytes: MAX_DOCUMENT_BYTES,
      },
    );
  }
}

const issue = (path, message) => ({
  location: 'body',
  path: ['document', ...path].join('.'),
  message,
});

/**
 * Every reference must belong to this store: its own uploads, collections and products, its
 * granted listings and its own active Page links. Anything else (another tenant's image, a
 * forged ID, an archived product) is refused with the path of the offending field.
 */
export async function assertReferences(conn, businessId, document) {
  const refs = listReferences(document);
  const idsOf = (kind) => [...new Set(refs.filter((r) => r.kind === kind).map((r) => r.id))];
  // Sequential, not Promise.all: `conn` may be one transaction connection, where the
  // adapter wraps each statement in its own savepoint. Parallel statements on that one
  // client interleave their savepoints, and releasing the first destroys the rest
  // ("savepoint does not exist" -> 500 whenever two reference kinds are present).
  const media = await repo.findStoreMedia(conn, businessId, idsOf('media'));
  const collections = await repo.findStoreCollections(conn, businessId, idsOf('collection'));
  const products = await repo.findOwnProducts(conn, businessId, idsOf('product'));
  const listings = await repo.findGrantedListings(conn, businessId, idsOf('listing'));
  const pages = await repo.findStorePageLinks(conn, businessId, idsOf('page'));
  const index = (rows) => new Map(rows.map((r) => [String(r.id), r]));
  const found = {
    media: index(media),
    collection: index(collections),
    product: index(products),
    listing: index(listings),
    page: index(pages),
  };
  const issues = [];
  for (const ref of refs) {
    const row = found[ref.kind].get(ref.id);
    if (!row) {
      const what = {
        media: 'This image is not in your uploads.',
        collection: 'This collection does not exist in this store.',
        product: 'This product does not exist in this business.',
        listing: 'This shared item is not listed in this store.',
        page: 'This Page is not linked to this store.',
      }[ref.kind];
      issues.push(issue(ref.path, what));
    } else if (ref.kind === 'product' && row.status === 'archived') {
      issues.push(issue(ref.path, 'This product is archived.'));
    } else if (ref.kind === 'listing' && row.status !== 'active') {
      issues.push(issue(ref.path, 'This shared item was removed from the store.'));
    } else if (ref.kind === 'page' && row.status !== 'active') {
      issues.push(issue(ref.path, 'This Page was unlinked from the store.'));
    }
  }
  if (issues.length) {
    throw new AppError(422, 'INVALID_REFERENCE', 'Some items in the theme are not available.', {
      issues,
    });
  }
  return idsOf('media');
}

async function insertSnapshot(conn, m, actor, { kind, document, sourceRevisionId = null }) {
  const mediaIds = await assertReferences(conn, m.businessId, document);
  const revision = await repo.insertRevision(conn, m.businessId, {
    kind,
    document,
    sourceRevisionId,
    userId: actor.userId,
    schemaVersion: THEME_SCHEMA_VERSION,
  });
  await repo.insertRevisionMedia(conn, m.businessId, revision.id, mediaIds);
  await repo.setDraftPointer(conn, m.businessId, revision.id);
  return revision;
}

const audit = (conn, m, actor, action, metadata) =>
  insertAuditLog(conn, {
    action,
    resourceType: 'storefront',
    resourceId: m.businessId,
    businessId: m.businessId,
    actorUserId: actor.userId,
    requestId: actor.requestId,
    metadata,
  });

/** A stored document, upgraded and re-validated against the current schema. */
function parseStored(document) {
  const result = themeDocumentSchema.safeParse(upgradeDocument(document));
  if (!result.success) {
    throw new AppError(422, 'REVISION_INVALID', 'This version can no longer be used.', {
      issues: result.error.issues.map((i) => ({
        location: 'body',
        path: ['document', ...i.path].join('.'),
        message: i.message,
      })),
    });
  }
  return result.data;
}

// ---------------------------------------------------------------------------------------------
// Editor state

async function pointers(db, businessId, store) {
  const [draft, published] = await Promise.all([
    store.draft_revision_id ? repo.findRevision(db, businessId, store.draft_revision_id) : null,
    store.published_revision_id
      ? repo.findRevision(db, businessId, store.published_revision_id)
      : null,
  ]);
  return { draft, published };
}

/** Names for the products and shared items a document points at, for the editor's pickers. */
async function referenceLabels(db, businessId, document) {
  const refs = listReferences(document);
  const idsOf = (kind) => [...new Set(refs.filter((r) => r.kind === kind).map((r) => r.id))];
  const [products, listings] = await Promise.all([
    repo.findOwnProducts(db, businessId, idsOf('product')),
    repo.findGrantedListings(db, businessId, idsOf('listing')),
  ]);
  return Object.fromEntries([
    ...products.map((p) => [`product:${p.id}`, p.name]),
    ...listings.map((l) => [`listing:${l.id}`, l.name]),
  ]);
}

export async function getEditor(db, m) {
  const store = await storeRepo.findStorefront(db, m.businessId);
  if (!store) throw notConfigured();
  const [{ draft, published }, collections, pages, brands, categories] = await Promise.all([
    pointers(db, m.businessId, store),
    repo.listEditorCollections(db, m.businessId),
    repo.listEditorPageLinks(db, m.businessId),
    repo.listEditorBrands(db, m.businessId),
    storeRepo.listPublicCategories(db, m.businessId),
  ]);
  const document = draft ? upgradeDocument(draft.document) : defaultDocument();
  return {
    store: { slug: store.slug, status: store.status },
    labels: await referenceLabels(db, m.businessId, document),
    draft: revisionMeta(draft),
    published: published
      ? {
          ...revisionMeta(published),
          publishedAt: store.theme_published_at?.toISOString() ?? null,
        }
      : null,
    document,
    defaults: { document: defaultDocument(), sections: sectionTemplates() },
    options: {
      locales: LOCALES,
      fonts: THEME_FONTS,
      modes: COLOR_MODES,
      spacing: SPACING,
      buttonShapes: BUTTON_SHAPES,
      photoCrops: PHOTO_CROPS,
      densities: DENSITIES,
      focusPoints: FOCUS_POINTS,
      benefitIcons: BENEFIT_ICONS,
      sectionTypes: SECTION_TYPES,
      plannedSections: PLANNED_SECTIONS,
      maxBytes: MAX_DOCUMENT_BYTES,
    },
    preset: PRESET,
    catalog: {
      collections: collections.map((c) => ({
        id: String(c.id),
        name: c.name,
        slug: c.slug,
        visible: Boolean(c.visible),
      })),
      pages: pages.map((p) => ({
        id: String(p.id),
        name: p.display_name,
        ref: p.ref_slug,
        effective: Number(p.effective) === 1,
      })),
      brands,
      categories,
    },
  };
}

export async function listRevisions(db, m) {
  const store = await storeRepo.findStorefront(db, m.businessId);
  if (!store) throw notConfigured();
  const rows = await repo.listRevisions(db, m.businessId);
  const draftId = store.draft_revision_id === null ? null : String(store.draft_revision_id);
  const publishedId =
    store.published_revision_id === null ? null : String(store.published_revision_id);
  return {
    revisions: rows.map((r) => ({
      id: String(r.id),
      number: Number(r.number),
      kind: r.kind,
      sourceNumber: r.source_number === null ? null : Number(r.source_number),
      createdAt: r.created_at.toISOString(),
      createdBy: r.created_by_name ?? null,
      isDraft: String(r.id) === draftId,
      isPublished: String(r.id) === publishedId,
    })),
  };
}

async function stateAfter(db, m) {
  const store = await storeRepo.findStorefront(db, m.businessId);
  const { draft, published } = await pointers(db, m.businessId, store);
  return {
    draft: revisionMeta(draft),
    published: published
      ? { ...revisionMeta(published), publishedAt: store.theme_published_at?.toISOString() ?? null }
      : null,
    document: draft ? upgradeDocument(draft.document) : defaultDocument(),
  };
}

// ---------------------------------------------------------------------------------------------
// Writes

export async function saveDraft(db, m, actor, { baseRevisionId, document }) {
  assertSize(document);
  await withTransaction(db, async (conn) => {
    const store = await storeRepo.findStorefront(conn, m.businessId, { forUpdate: true });
    if (!store) throw notConfigured();
    await assertBase(conn, m.businessId, store, baseRevisionId);
    const revision = await insertSnapshot(conn, m, actor, { kind: 'save', document });
    await audit(conn, m, actor, 'storefront.theme_saved', {
      revision: revision.number,
      sections: document.sections.length,
    });
  });
  return stateAfter(db, m);
}

export async function restoreRevision(db, m, actor, revisionId, { baseRevisionId }) {
  await withTransaction(db, async (conn) => {
    const store = await storeRepo.findStorefront(conn, m.businessId, { forUpdate: true });
    if (!store) throw notConfigured();
    await assertBase(conn, m.businessId, store, baseRevisionId);
    const source = await repo.findRevision(conn, m.businessId, revisionId);
    if (!source) throw notFound();
    const document = parseStored(source.document);
    const revision = await insertSnapshot(conn, m, actor, {
      kind: 'restore',
      document,
      sourceRevisionId: source.id,
    });
    await audit(conn, m, actor, 'storefront.theme_restored', {
      revision: revision.number,
      restoredFrom: Number(source.number),
    });
  });
  return stateAfter(db, m);
}

export async function resetToPreset(db, m, actor, { baseRevisionId }) {
  await withTransaction(db, async (conn) => {
    const store = await storeRepo.findStorefront(conn, m.businessId, { forUpdate: true });
    if (!store) throw notConfigured();
    await assertBase(conn, m.businessId, store, baseRevisionId);
    const revision = await insertSnapshot(conn, m, actor, {
      kind: 'reset',
      document: defaultDocument(),
    });
    await audit(conn, m, actor, 'storefront.theme_reset', { revision: revision.number });
  });
  return stateAfter(db, m);
}

/**
 * Publishes the current draft: one pointer update in one transaction, after re-checking every
 * reference. Product visibility and SKU grants are not touched; they keep deciding what the
 * published theme can show.
 */
export async function publishRevision(db, m, actor, { revisionId }) {
  await withTransaction(db, async (conn) => {
    const store = await storeRepo.findStorefront(conn, m.businessId, { forUpdate: true });
    if (!store) throw notConfigured();
    await assertBase(conn, m.businessId, store, revisionId);
    if (String(store.published_revision_id) === String(revisionId)) return;
    const revision = await repo.findRevision(conn, m.businessId, revisionId);
    if (!revision) throw notFound();
    await assertReferences(conn, m.businessId, parseStored(revision.document));
    const previous = store.published_revision_id
      ? await repo.findRevision(conn, m.businessId, store.published_revision_id)
      : null;
    await repo.setPublishedPointer(conn, m.businessId, revisionId, actor.userId);
    await audit(conn, m, actor, 'storefront.theme_published', {
      revision: Number(revision.number),
      previousRevision: previous ? Number(previous.number) : null,
    });
  });
  return stateAfter(db, m);
}

// ---------------------------------------------------------------------------------------------
// Rendering: resolve a document into the strict public shape. IDs become public slugs or are
// dropped, images become URLs and product sections are read from the live catalog (prices,
// stock, visibility and grants are never copied into the theme).

const INFO_PATHS = {
  shipping: '/pages/shipping',
  returns: '/pages/returns',
  privacy: '/pages/privacy',
  contact: '/contact',
  track: '/orders/track',
};

/**
 * @param {import('../../db/pool.js').PgPool} db
 * @param {{ businessId: string, currency: string, ref: string|null, preview: boolean }} ctx
 * @param {object} document  a parsed theme document
 * @param {{ revision: number|null }} meta
 */
export async function resolveTheme(db, ctx, document, meta = { revision: null }) {
  const { businessId } = ctx;
  const refs = listReferences(document);
  const idsOf = (kind) => [...new Set(refs.filter((r) => r.kind === kind).map((r) => r.id))];
  const productIds = idsOf('product');
  const listingIds = idsOf('listing');
  const [media, collections, pages, targets] = await Promise.all([
    repo.findStoreMedia(db, businessId, idsOf('media')),
    repo.findStoreCollections(db, businessId, idsOf('collection')),
    repo.findStorePageLinks(db, businessId, idsOf('page')),
    productIds.length || listingIds.length
      ? storeRepo.listPublicProducts(db, businessId, {
          keys: { productIds, listingIds },
          page: 1,
          pageSize: productIds.length + listingIds.length,
          sort: 'newest',
        })
      : { rows: [] },
  ]);
  const mediaById = new Map(media.map((r) => [String(r.id), r]));
  const collectionById = new Map(
    collections.filter((c) => c.visible).map((c) => [String(c.id), c]),
  );
  const pageById = new Map(
    pages.filter((p) => Number(p.effective) === 1).map((p) => [String(p.id), p]),
  );
  const visibleProduct = new Map();
  for (const r of targets.rows) {
    visibleProduct.set(Number(r.own) === 1 ? `product:${r.id}` : `listing:${r.listing_id}`, r);
  }

  const mediaUrl = (row) =>
    ctx.preview ? adminMediaUrl(businessId, row.id) : publicMediaUrl(row.storage_key);
  const productImage = (r) =>
    ctx.preview && r.media_id
      ? {
          url: adminMediaUrl(r.source_id, r.media_id),
          alt: r.alt_text ?? null,
          width: Number(r.width),
          height: Number(r.height),
        }
      : publicImage(r);

  const image = (img) => {
    if (!img) return null;
    const main = mediaById.get(String(img.mediaId));
    if (!main) return null;
    const mobile = img.mobileMediaId ? mediaById.get(String(img.mobileMediaId)) : null;
    return {
      url: mediaUrl(main),
      width: Number(main.width),
      height: Number(main.height),
      mobile: mobile
        ? { url: mediaUrl(mobile), width: Number(mobile.width), height: Number(mobile.height) }
        : null,
      alt: img.alt ?? {},
      focus: img.focus,
    };
  };
  const plainImage = (id) => {
    const row = id ? mediaById.get(String(id)) : null;
    return row
      ? { url: mediaUrl(row), width: Number(row.width), height: Number(row.height) }
      : null;
  };

  const link = (target) => {
    if (!target) return null;
    switch (target.type) {
      case 'home':
        return { to: '' };
      case 'catalog':
        return { to: '/products' };
      case 'category':
        return { to: `/products?category=${encodeURIComponent(target.category)}` };
      case 'collection': {
        const c = collectionById.get(String(target.collectionId));
        return c ? { to: `/products?collection=${c.slug}` } : null;
      }
      case 'product':
      case 'listing': {
        const id = target.type === 'product' ? target.productId : target.listingId;
        const r = visibleProduct.get(`${target.type}:${id}`);
        return r ? { to: `/products/${r.slug}` } : null;
      }
      case 'info':
        return { to: INFO_PATHS[target.page] };
      case 'url':
        return { href: target.href };
      default:
        return null;
    }
  };
  const navLink = (item) => {
    const to = link(item.target);
    if (!to) return null;
    return {
      id: item.id,
      label: item.label,
      link: to,
      ...(item.children ? { children: item.children.map(navLink).filter(Boolean) } : {}),
    };
  };
  const ctaOf = (cta) => {
    const to = cta && link(cta.target);
    return to ? { label: cta.label, link: to } : null;
  };

  const items = async (section) => {
    const src = section.source;
    const query = { page: 1, pageSize: section.limit, sort: 'newest' };
    let viewAll = null;
    if (src.type === 'latest') {
      if (ctx.ref) query.ref = ctx.ref;
      viewAll = { to: '/products' };
    } else if (src.type === 'products') {
      query.keys = {
        productIds: src.items.filter((i) => i.kind === 'product').map((i) => i.id),
        listingIds: src.items.filter((i) => i.kind === 'listing').map((i) => i.id),
      };
      query.pageSize = src.items.length;
    } else if (src.type === 'collection') {
      const c = collectionById.get(String(src.collectionId));
      if (!c) return { items: [], viewAll: null };
      query.collection = c.slug;
      viewAll = { to: `/products?collection=${c.slug}` };
    } else if (src.type === 'brand') {
      query.brand = src.brand;
    } else if (src.type === 'page') {
      const p = pageById.get(String(src.pageLinkId));
      if (!p) return { items: [], viewAll: null };
      query.ref = p.ref_slug;
    }
    const { rows } = await storeRepo.listPublicProducts(db, businessId, query);
    let ordered = rows;
    if (src.type === 'products') {
      const byKey = new Map(
        rows.map((r) => [Number(r.own) === 1 ? `product:${r.id}` : `listing:${r.listing_id}`, r]),
      );
      ordered = src.items.map((i) => byKey.get(`${i.kind}:${i.id}`)).filter(Boolean);
    }
    return {
      items: ordered.slice(0, section.limit).map((r) => catalogItem(r, ctx.currency, productImage)),
      viewAll,
    };
  };

  const sections = [];
  for (const s of document.sections) {
    if (s.hidden) continue;
    const base = { id: s.id, type: s.type };
    switch (s.type) {
      case 'hero':
        sections.push({
          ...base,
          slides: s.slides.map((slide) => ({
            id: slide.id,
            title: slide.title,
            body: slide.body,
            cta: ctaOf(slide.cta),
            image: image(slide.image),
          })),
        });
        break;
      case 'categoryTiles':
        sections.push({
          ...base,
          title: s.title,
          tiles: s.tiles
            .map((tile) => {
              const to = link(
                tile.source.type === 'category'
                  ? { type: 'category', category: tile.source.category }
                  : { type: 'collection', collectionId: tile.source.collectionId },
              );
              if (!to) return null;
              const fallback =
                tile.source.type === 'category'
                  ? tile.source.category
                  : collectionById.get(String(tile.source.collectionId))?.name;
              const label = tile.label.en || tile.label.bn ? tile.label : { en: fallback };
              return { id: tile.id, label, link: to, image: image(tile.image) };
            })
            .filter(Boolean),
        });
        break;
      case 'productCollection':
        sections.push({ ...base, title: s.title, ...(await items(s)) });
        break;
      case 'promo':
        sections.push({
          ...base,
          title: s.title,
          body: s.body,
          cta: ctaOf(s.cta),
          image: image(s.image),
          tone: s.tone,
        });
        break;
      case 'benefits':
        sections.push({ ...base, title: s.title, items: s.items });
        break;
      case 'gallery': {
        const images = s.images
          .map((entry) => {
            const img = image(entry.image);
            return img ? { id: entry.id, image: img, link: link(entry.target) } : null;
          })
          .filter(Boolean);
        if (images.length) sections.push({ ...base, title: s.title, images });
        break;
      }
      case 'contact':
        sections.push({
          ...base,
          title: s.title,
          body: s.body,
          showPhone: s.showPhone,
          showEmail: s.showEmail,
          showAddress: s.showAddress,
        });
        break;
      case 'policies':
        sections.push({ ...base, title: s.title, pages: s.pages });
        break;
      case 'sale': {
        const offers = await runningOffers(db, businessId);
        // The countdown runs from the server's clock, never the visitor's.
        const serverTime = new Date().toISOString();
        if (offers.length)
          sections.push({ ...base, title: s.title, body: s.body, offers, serverTime });
        break;
      }
      case 'reviews': {
        const reviews = await latestReviews(db, businessId, 6);
        // An empty section is not shown.
        if (reviews.length)
          sections.push({
            ...base,
            title: s.title,
            items: reviews.map((r) => ({ ...reviewShape(r), product: r.product_name })),
          });
        break;
      }
      case 'newsletter':
        sections.push({ ...base, title: s.title, body: s.body });
        break;
      default:
        sections.push({ ...base, title: s.title });
    }
  }

  const announcement = document.header.announcement;
  return {
    revision: meta.revision,
    locales: document.locales,
    brand: {
      name: document.brand.name,
      tagline: document.brand.tagline,
      logo: plainImage(document.brand.logoMediaId),
      favicon: plainImage(document.brand.faviconMediaId),
    },
    tokens: resolveTokens(document.theme),
    header: {
      announcement: announcement.enabled
        ? { text: announcement.text, link: link(announcement.target) }
        : null,
      links: document.header.links.map(navLink).filter(Boolean),
    },
    footer: {
      links: document.footer.links.map(navLink).filter(Boolean),
      note: document.footer.note,
    },
    product: document.product,
    checkout: document.checkout,
    chat: document.chat,
    content: document.content,
    sections,
  };
}

/** The published theme of a store row, or null when the owner has not published one. */
export async function resolvePublishedTheme(db, store, { ref }) {
  if (!store.published_revision_id) return null;
  const revision = await repo.findRevision(db, store.business_id, store.published_revision_id);
  if (!revision) return null;
  return resolveTheme(
    db,
    { businessId: String(store.business_id), currency: store.currency, ref, preview: false },
    upgradeDocument(revision.document),
    { revision: Number(revision.number) },
  );
}
