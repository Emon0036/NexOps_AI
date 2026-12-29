import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../shared/errors.js';
import { insertAuditLog } from '../audit/audit.repository.js';
import { publicMediaUrl } from '../media/media.service.js';
import { PAGE_RIGHTS_TTL_DAYS, verifyPageRights } from './pageRights.js';
import * as storeRepo from './storefront.repository.js';
import * as repo from './shared.repository.js';
import { normalizeSlug } from './storefront.schemas.js';

/**
 * Commerce 2.2: one selling store (the current business) promoted by several Facebook Pages,
 * with collections, variant families and per-SKU listing grants from other businesses of the
 * same owner. Nothing here copies products or stock and nothing links a Page automatically.
 */

const notFound = () => new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');
const ownerRequired = () =>
  new AppError(
    403,
    'OWNER_RIGHTS_REQUIRED',
    'You need to be an active owner of both businesses to do this.',
  );

const iso = (value) => (value ? new Date(value).toISOString() : null);
const parseJson = (value) => (typeof value === 'string' ? JSON.parse(value) : (value ?? null));

async function audit(conn, actor, businessId, action, resourceType, resourceId, metadata) {
  await insertAuditLog(conn, {
    action,
    resourceType,
    resourceId,
    businessId,
    actorUserId: actor.userId,
    requestId: actor.requestId,
    metadata,
  });
}

// ---------------------------------------------------------------------------------------------
// Page links

const CHECK_LABELS = {
  store_owner: 'You are an active owner of this store’s business',
  page_owner: 'You are an active owner of the business that connected this Page',
  page_connected: 'The Page’s Messenger connection is active',
  not_linked_elsewhere: 'The Page is not promoting another store',
  page_rights: 'Meta confirms the saved Page connection still works',
};

const CHECK_ERRORS = {
  store_owner: () => ownerRequired(),
  page_owner: () => ownerRequired(),
  page_connected: () =>
    new AppError(409, 'PAGE_NOT_CONNECTED', 'Reconnect this Page in Integrations first.'),
  not_linked_elsewhere: () =>
    new AppError(409, 'PAGE_LINKED_ELSEWHERE', 'This Page already promotes another store.'),
  PAGE_CHECK_UNAVAILABLE: () =>
    new AppError(
      503,
      'PAGE_CHECK_UNAVAILABLE',
      'The Page could not be checked with Meta right now. Try again later.',
    ),
  PAGE_NOT_CONNECTED: () =>
    new AppError(409, 'PAGE_NOT_CONNECTED', 'Reconnect this Page in Integrations first.'),
  default: () =>
    new AppError(
      409,
      'PAGE_RIGHTS_REJECTED',
      'Meta did not confirm access to this Page. Reconnect it in Integrations, then try again.',
    ),
};

function linkState(row) {
  if (row.status === 'revoked') return 'revoked';
  if (row.channel_status !== 'connected') return 'page_disconnected';
  if (!Number(row.linker_owns_store) || !Number(row.linker_owns_page)) return 'rights_lost';
  if (new Date(row.rights_expires_at) <= new Date()) return 'expired';
  return 'active';
}

function linkShape(row) {
  return {
    id: String(row.id),
    ref: row.ref_slug,
    pageName: row.page_name,
    pageId: row.page_id,
    channelId: String(row.channel_id),
    business: { id: String(row.channel_business_id), name: row.channel_business_name },
    sameBusiness: String(row.channel_business_id) === String(row.store_business_id),
    status: row.status,
    state: linkState(row),
    defaultCollection: row.default_collection_id
      ? { id: String(row.default_collection_id), name: row.default_collection_name }
      : null,
    aiWholeStore: Boolean(row.ai_whole_store),
    rightsVerifiedAt: iso(row.rights_verified_at),
    rightsExpiresAt: iso(row.rights_expires_at),
    revokedAt: iso(row.revoked_at),
  };
}

export async function listPages(db, m, actor) {
  const [links, channels, collections] = await Promise.all([
    repo.listPageLinks(db, m.businessId),
    repo.listEligibleChannels(db, actor.userId),
    repo.listCollections(db, m.businessId),
  ]);
  const activeHere = new Set(
    links.filter((l) => l.status === 'active').map((l) => String(l.channel_id)),
  );
  return {
    links: links.map(linkShape),
    eligible: channels
      .filter((c) => !activeHere.has(String(c.id)))
      .map((c) => ({
        channelId: String(c.id),
        pageName: c.display_name,
        business: { id: String(c.business_id), name: c.business_name },
        linkedElsewhere:
          c.linked_store_id !== null &&
          c.linked_store_id !== undefined &&
          String(c.linked_store_id) !== m.businessId,
      })),
    collections: collections.map((c) => ({ id: String(c.id), name: c.name })),
    rightsTtlDays: PAGE_RIGHTS_TTL_DAYS,
  };
}

/**
 * Every check for linking a channel to this store. Channels of businesses the user does not own
 * are reported as not found, so a forged id reveals nothing about other tenants.
 */
async function runLinkChecks(db, config, m, actor, channelId, { exceptStore = m.businessId } = {}) {
  const channel = await repo.findChannelForLink(db, channelId);
  if (!channel || !(await repo.isOwner(db, channel.business_id, actor.userId))) throw notFound();
  const checks = [];
  const add = (key, ok) => checks.push({ key, ok, label: CHECK_LABELS[key] });
  add('store_owner', await repo.isOwner(db, m.businessId, actor.userId));
  add('page_owner', true);
  add('page_connected', channel.status === 'connected');
  const [elsewhere] = await db.execute(
    'SELECT store_business_id FROM store_page_links WHERE active_channel_id = ?',
    [channelId],
  );
  add(
    'not_linked_elsewhere',
    elsewhere.length === 0 || String(elsewhere[0].store_business_id) === String(exceptStore),
  );
  let rights = { ok: false, reason: null };
  if (checks.every((c) => c.ok)) rights = await verifyPageRights(config, channel);
  checks.push({ key: 'page_rights', ok: rights.ok, label: CHECK_LABELS.page_rights });
  return { channel, checks, rightsReason: rights.reason, ok: checks.every((c) => c.ok) };
}

function failure(result) {
  const failed = result.checks.find((c) => !c.ok);
  if (failed.key !== 'page_rights') return CHECK_ERRORS[failed.key]();
  return (CHECK_ERRORS[result.rightsReason] ?? CHECK_ERRORS.default)();
}

async function freeRefSlug(conn, storeBusinessId, channel) {
  const base = normalizeSlug(channel.display_name).slice(0, 40).replace(/-+$/, '') || 'page';
  for (let n = 1; n <= 50; n += 1) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    if (!(await repo.refSlugTaken(conn, storeBusinessId, candidate))) return candidate;
  }
  return `page-${channel.id}`;
}

async function assertStoreCollection(conn, storeBusinessId, collectionId) {
  if (!collectionId) return;
  if (!(await repo.findCollection(conn, storeBusinessId, collectionId))) {
    throw new AppError(422, 'COLLECTION_NOT_FOUND', 'Choose one of this store’s collections.');
  }
}

export async function linkPage(db, config, m, actor, input) {
  const result = await runLinkChecks(db, config, m, actor, input.channelId);
  if (input.preview) {
    return {
      preview: {
        page: { name: result.channel.display_name, business: result.channel.business_name },
        checks: result.checks,
        ok: result.ok,
      },
    };
  }
  if (!result.ok) throw failure(result);

  const linkId = await withTransaction(db, async (conn) => {
    // Re-check inside the transaction: ownership or the connection may have changed meanwhile.
    const channel = await repo.findChannelForLink(conn, input.channelId, { lock: true });
    if (channel.status !== 'connected') throw CHECK_ERRORS.page_connected();
    if (
      !(await repo.isOwner(conn, m.businessId, actor.userId)) ||
      !(await repo.isOwner(conn, channel.business_id, actor.userId))
    ) {
      throw ownerRequired();
    }
    await assertStoreCollection(conn, m.businessId, input.defaultCollectionId);
    const existing = await repo.findLinkByChannel(conn, m.businessId, input.channelId);
    if (existing?.status === 'active') {
      throw new AppError(409, 'PAGE_ALREADY_LINKED', 'This Page already promotes this store.');
    }
    const values = {
      storeBusinessId: m.businessId,
      channelBusinessId: String(channel.business_id),
      channelId: input.channelId,
      defaultCollectionId: input.defaultCollectionId,
      userId: actor.userId,
      ttlDays: PAGE_RIGHTS_TTL_DAYS,
    };
    let id;
    try {
      if (existing) {
        await repo.reactivatePageLink(conn, m.businessId, existing.id, values);
        id = String(existing.id);
      } else {
        id = await repo.insertPageLink(conn, {
          ...values,
          refSlug: await freeRefSlug(conn, m.businessId, channel),
        });
      }
    } catch (error) {
      if (error?.code === 'ER_DUP_ENTRY') throw CHECK_ERRORS.not_linked_elsewhere();
      throw error;
    }
    const metadata = {
      storeBusinessId: m.businessId,
      channelBusinessId: String(channel.business_id),
      channelId: input.channelId,
      pageName: channel.display_name,
    };
    await audit(
      conn,
      actor,
      m.businessId,
      'storefront.page_linked',
      'store_page_link',
      id,
      metadata,
    );
    if (String(channel.business_id) !== m.businessId) {
      await audit(
        conn,
        actor,
        channel.business_id,
        'storefront.page_linked',
        'store_page_link',
        id,
        metadata,
      );
    }
    return id;
  });
  return { link: linkShape(await repo.findPageLink(db, m.businessId, linkId)) };
}

export async function reverifyPage(db, config, m, actor, linkId) {
  const link = await repo.findPageLink(db, m.businessId, linkId);
  if (!link) throw notFound();
  if (link.status !== 'active') {
    throw new AppError(409, 'LINK_REVOKED', 'This Page link was removed. Connect the Page again.');
  }
  const result = await runLinkChecks(db, config, m, actor, String(link.channel_id));
  if (!result.ok) throw failure(result);
  await withTransaction(db, async (conn) => {
    await repo.refreshPageRights(conn, m.businessId, linkId, actor.userId, PAGE_RIGHTS_TTL_DAYS);
    await audit(
      conn,
      actor,
      m.businessId,
      'storefront.page_reverified',
      'store_page_link',
      linkId,
      {
        channelId: String(link.channel_id),
      },
    );
  });
  return { link: linkShape(await repo.findPageLink(db, m.businessId, linkId)) };
}

export async function updatePageLink(db, m, actor, linkId, input) {
  await withTransaction(db, async (conn) => {
    const link = await repo.findPageLink(conn, m.businessId, linkId, { forUpdate: true });
    if (!link) throw notFound();
    if (input.defaultCollectionId !== undefined) {
      await assertStoreCollection(conn, m.businessId, input.defaultCollectionId);
      await repo.setLinkDefaultCollection(conn, m.businessId, linkId, input.defaultCollectionId);
    }
    if (input.aiWholeStore !== undefined) {
      await repo.setLinkAiWholeStore(conn, m.businessId, linkId, input.aiWholeStore);
    }
    await audit(
      conn,
      actor,
      m.businessId,
      'storefront.page_link_updated',
      'store_page_link',
      linkId,
      input,
    );
  });
  return { link: linkShape(await repo.findPageLink(db, m.businessId, linkId)) };
}

/** Detaches a Page from the store. Its Messenger connection, inbox and history stay as they are. */
export async function revokePage(db, m, actor, linkId) {
  await withTransaction(db, async (conn) => {
    const link = await repo.findPageLink(conn, m.businessId, linkId, { forUpdate: true });
    if (!link) throw notFound();
    if (link.status !== 'active') return;
    await repo.revokePageLink(conn, m.businessId, linkId, actor.userId);
    const metadata = { channelId: String(link.channel_id), pageName: link.page_name };
    await audit(
      conn,
      actor,
      m.businessId,
      'storefront.page_unlinked',
      'store_page_link',
      linkId,
      metadata,
    );
    if (String(link.channel_business_id) !== m.businessId) {
      await audit(
        conn,
        actor,
        link.channel_business_id,
        'storefront.page_unlinked',
        'store_page_link',
        linkId,
        metadata,
      );
    }
  });
  return { link: linkShape(await repo.findPageLink(db, m.businessId, linkId)) };
}

// ---------------------------------------------------------------------------------------------
// Collections

function collectionShape(row) {
  return {
    id: String(row.id),
    slug: row.slug,
    name: row.name,
    description: row.description,
    visible: Boolean(row.visible),
    position: Number(row.position),
    itemCount: Number(row.item_count ?? 0),
  };
}

export async function listCollections(db, m) {
  return { collections: (await repo.listCollections(db, m.businessId)).map(collectionShape) };
}

const slugTaken = () =>
  new AppError(409, 'SLUG_TAKEN', 'Another collection already uses this address.', {
    issues: [{ location: 'body', path: 'slug', message: 'This address is already taken.' }],
  });

export async function createCollection(db, m, actor, input) {
  const slug = input.slug ?? (normalizeSlug(input.name).slice(0, 80).replace(/-+$/, '') || null);
  if (!slug) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Enter an address using letters or numbers.', {
      issues: [
        { location: 'body', path: 'slug', message: 'Enter an address using letters or numbers.' },
      ],
    });
  }
  const id = await withTransaction(db, async (conn) => {
    let created;
    try {
      created = await repo.insertCollection(conn, m.businessId, { ...input, slug });
    } catch (error) {
      if (error?.code === 'ER_DUP_ENTRY') throw slugTaken();
      throw error;
    }
    await audit(conn, actor, m.businessId, 'storefront.collection_created', 'collection', created, {
      slug,
    });
    return created;
  });
  const row = (await repo.listCollections(db, m.businessId)).find((c) => String(c.id) === id);
  return { collection: collectionShape(row) };
}

export async function updateCollection(db, m, actor, collectionId, input) {
  await withTransaction(db, async (conn) => {
    if (!(await repo.findCollection(conn, m.businessId, collectionId))) throw notFound();
    try {
      await repo.updateCollection(conn, m.businessId, collectionId, input);
    } catch (error) {
      if (error?.code === 'ER_DUP_ENTRY') throw slugTaken();
      throw error;
    }
    await audit(
      conn,
      actor,
      m.businessId,
      'storefront.collection_updated',
      'collection',
      collectionId,
      {
        fields: Object.keys(input).join(','),
      },
    );
  });
  const row = (await repo.listCollections(db, m.businessId)).find(
    (c) => String(c.id) === collectionId,
  );
  return { collection: collectionShape(row) };
}

export async function deleteCollection(db, m, actor, collectionId) {
  await withTransaction(db, async (conn) => {
    const row = await repo.findCollection(conn, m.businessId, collectionId);
    if (!row) throw notFound();
    try {
      await repo.deleteCollection(conn, m.businessId, collectionId);
    } catch (error) {
      if (error?.code === 'ER_ROW_IS_REFERENCED_2') {
        throw new AppError(
          409,
          'COLLECTION_IN_USE',
          'A Page opens on this collection. Choose another landing collection for it first.',
        );
      }
      throw error;
    }
    await audit(
      conn,
      actor,
      m.businessId,
      'storefront.collection_deleted',
      'collection',
      collectionId,
      {
        slug: row.slug,
      },
    );
  });
}

// ---------------------------------------------------------------------------------------------
// Product families (variants)

const cents = (value) => Math.round(Number(value) * 100);

function familyShape(row, variants) {
  const active = variants.filter((v) => v.status === 'active');
  const prices = active.map((v) => v.price);
  const byCents = [...prices].sort((a, b) => cents(a) - cents(b));
  return {
    id: String(row.id),
    name: row.name,
    optionNames: parseJson(row.option_names),
    variants: variants.map((v) => ({
      id: String(v.id),
      sku: v.sku,
      name: v.name,
      options: parseJson(v.variant_options),
      price: v.price,
      stockQty: Number(v.stock_qty),
      status: v.status,
      visible: Boolean(v.storefront_visible),
    })),
    // Derived, never stored: the parent has no stock or price of its own.
    totals: {
      variantCount: variants.length,
      stockQty: active.reduce((sum, v) => sum + Number(v.stock_qty), 0),
      inStockVariants: active.filter((v) => Number(v.stock_qty) > 0).length,
      priceMin: byCents[0] ?? null,
      priceMax: byCents.at(-1) ?? null,
    },
  };
}

export async function listFamilies(db, m) {
  const families = await repo.listFamilies(db, m.businessId);
  const variants = await repo.listFamilyVariants(
    db,
    m.businessId,
    families.map((f) => String(f.id)),
  );
  return {
    families: families.map((f) =>
      familyShape(
        f,
        variants.filter((v) => String(v.family_id) === String(f.id)),
      ),
    ),
  };
}

async function familyById(db, m, familyId) {
  const row = await repo.findFamily(db, m.businessId, familyId);
  const variants = await repo.listFamilyVariants(db, m.businessId, [familyId]);
  return familyShape(row, variants);
}

export async function createFamily(db, m, actor, input) {
  const id = await withTransaction(db, async (conn) => {
    const created = await repo.insertFamily(conn, m.businessId, input);
    await audit(conn, actor, m.businessId, 'products.family_created', 'product_family', created, {
      name: input.name,
      optionNames: input.optionNames.join(','),
    });
    return created;
  });
  return { family: await familyById(db, m, id) };
}

export async function updateFamily(db, m, actor, familyId, input) {
  await withTransaction(db, async (conn) => {
    if (!(await repo.findFamily(conn, m.businessId, familyId, { forUpdate: true })))
      throw notFound();
    if (input.optionNames && (await repo.countFamilyProducts(conn, m.businessId, familyId)) > 0) {
      throw new AppError(
        409,
        'FAMILY_IN_USE',
        'Options cannot change while products use this group. Remove its variants first.',
      );
    }
    await repo.updateFamily(conn, m.businessId, familyId, input);
    await audit(conn, actor, m.businessId, 'products.family_updated', 'product_family', familyId, {
      fields: Object.keys(input).join(','),
    });
  });
  return { family: await familyById(db, m, familyId) };
}

export async function deleteFamily(db, m, actor, familyId) {
  await withTransaction(db, async (conn) => {
    if (!(await repo.findFamily(conn, m.businessId, familyId, { forUpdate: true })))
      throw notFound();
    if ((await repo.countFamilyProducts(conn, m.businessId, familyId)) > 0) {
      throw new AppError(409, 'FAMILY_IN_USE', 'Remove the variants from this group first.');
    }
    await repo.deleteFamily(conn, m.businessId, familyId);
    await audit(
      conn,
      actor,
      m.businessId,
      'products.family_deleted',
      'product_family',
      familyId,
      {},
    );
  });
}

/**
 * Validates a variant assignment against its family: one non-empty value for each option and
 * nothing else. Returns the options in the family's order and the normalized combination key.
 */
async function resolveVariant(conn, businessId, variant) {
  if (variant === null) return null;
  const family = await repo.findFamily(conn, businessId, variant.familyId);
  if (!family) {
    throw new AppError(422, 'FAMILY_NOT_FOUND', 'Choose one of your variant groups.');
  }
  const names = parseJson(family.option_names);
  const given = Object.keys(variant.options);
  if (given.length !== names.length || !names.every((n) => Object.hasOwn(variant.options, n))) {
    throw new AppError(422, 'VARIANT_OPTIONS_INVALID', `Enter a value for ${names.join(', ')}.`, {
      issues: [{ location: 'body', path: 'variant', message: `Enter ${names.join(', ')}.` }],
    });
  }
  const options = Object.fromEntries(names.map((n) => [n, variant.options[n].trim()]));
  const key = names.map((n) => `${n.toLowerCase()}=${options[n].toLowerCase()}`).join('|');
  return { familyId: variant.familyId, options, key };
}

// ---------------------------------------------------------------------------------------------
// Assignments (collections and Page promotion) for any listing of the store

async function validateAssignments(conn, storeBusinessId, { collectionIds, pageLinkIds }) {
  if (collectionIds?.length) {
    const found = await repo.findCollectionsForStore(conn, storeBusinessId, collectionIds);
    if (found.length !== collectionIds.length) {
      throw new AppError(422, 'COLLECTION_NOT_FOUND', 'Choose collections of this store.');
    }
  }
  if (pageLinkIds?.length) {
    const found = await repo.findLinksForStore(conn, storeBusinessId, pageLinkIds);
    if (found.length !== pageLinkIds.length || found.some((l) => l.status !== 'active')) {
      throw new AppError(422, 'PAGE_LINK_NOT_FOUND', 'Choose Pages connected to this store.');
    }
  }
}

async function replaceAssignments(conn, storeBusinessId, listingId, input) {
  if (input.collectionIds) {
    await repo.replaceCollectionsOfListing(conn, storeBusinessId, listingId, input.collectionIds);
  }
  if (input.pageLinkIds) {
    await repo.replacePagesOfListing(conn, storeBusinessId, listingId, input.pageLinkIds);
  }
}

/**
 * The 2.2 part of saving a store product (own SKU), run inside the caller's transaction:
 * brand, category, variant family and options, collections and Page promotion.
 */
export async function applyProductSharedFields(conn, m, productId, input) {
  const variant =
    input.variant === undefined
      ? undefined
      : await resolveVariant(conn, m.businessId, input.variant);
  try {
    await repo.setProductCatalogFields(conn, m.businessId, productId, {
      brand: input.brand,
      category: input.category,
      variant,
    });
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY') {
      throw new AppError(
        409,
        'VARIANT_TAKEN',
        'Another product in this group already has these options.',
        { issues: [{ location: 'body', path: 'variant', message: 'This combination is taken.' }] },
      );
    }
    throw error;
  }
  if (input.collectionIds || input.pageLinkIds) {
    await validateAssignments(conn, m.businessId, input);
    const listingId = await repo.ensureOwnListing(conn, m.businessId, productId);
    await replaceAssignments(conn, m.businessId, listingId, input);
  }
}

/** collectionIds and pageLinkIds per own product id, for the admin product table. */
export async function ownAssignments(db, storeBusinessId, productIds) {
  const listingIds = await repo.ownListingIds(db, storeBusinessId, productIds);
  const { collections, pages } = await repo.listAssignments(db, storeBusinessId, [
    ...listingIds.values(),
  ]);
  const byListing = (rows, key) => {
    const map = new Map();
    for (const r of rows) {
      const id = String(r.listing_id);
      if (!map.has(id)) map.set(id, []);
      map.get(id).push(String(r[key]));
    }
    return map;
  };
  const cols = byListing(collections, 'collection_id');
  const pgs = byListing(pages, 'link_id');
  return new Map(
    [...listingIds].map(([productId, listingId]) => [
      productId,
      { collectionIds: cols.get(listingId) ?? [], pageLinkIds: pgs.get(listingId) ?? [] },
    ]),
  );
}

// ---------------------------------------------------------------------------------------------
// Listing grants from other businesses of the same owner

export async function listSources(db, m, actor) {
  if (!(await repo.isOwner(db, m.businessId, actor.userId))) throw ownerRequired();
  const rows = await repo.listOwnedBusinesses(db, actor.userId, m.businessId);
  return {
    sources: rows.map((r) => ({
      id: String(r.id),
      name: r.name,
      activeProducts: Number(r.active_products),
    })),
  };
}

async function requireSource(db, m, actor, sourceBusinessId) {
  if (sourceBusinessId === m.businessId) {
    throw new AppError(
      422,
      'SAME_BUSINESS',
      'These are this store’s own products. Publish them on the Products tab.',
    );
  }
  if (!(await repo.isOwner(db, m.businessId, actor.userId))) throw ownerRequired();
  // A business the user does not own is reported as missing, like any forged id.
  if (!(await repo.isOwner(db, sourceBusinessId, actor.userId))) throw notFound();
}

export async function listSourceProducts(db, m, actor, sourceBusinessId, query) {
  await requireSource(db, m, actor, sourceBusinessId);
  const { rows, total } = await repo.listSourceProducts(db, m.businessId, sourceBusinessId, query);
  return {
    items: rows.map((r) => ({
      id: String(r.id),
      sku: r.sku,
      name: r.name,
      category: r.category,
      brand: r.brand,
      price: r.price,
      stockQty: Number(r.stock_qty),
      status: r.status,
      options: parseJson(r.variant_options),
      listing: r.listing_id ? { id: String(r.listing_id), status: r.listing_status } : null,
    })),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

/**
 * Grants selected SKUs of another owned business to this store. Only the reference is stored;
 * the source keeps stock, price and cost. Preview classifies each SKU and changes nothing.
 */
export async function grantListings(db, m, actor, input) {
  await requireSource(db, m, actor, input.sourceBusinessId);
  const run = async (conn) => {
    const products = await repo.lockSourceProducts(conn, input.sourceBusinessId, input.productIds);
    const byId = new Map(products.map((p) => [String(p.id), p]));
    const grantable = [];
    const blocked = [];
    for (const productId of input.productIds) {
      const product = byId.get(productId);
      if (!product) {
        blocked.push({ productId, reason: 'not_found' });
        continue;
      }
      const item = { productId, sku: product.sku, name: product.name };
      if (product.status !== 'active') {
        blocked.push({ ...item, reason: 'archived' });
        continue;
      }
      const existing = await repo.findListingBySku(
        conn,
        m.businessId,
        input.sourceBusinessId,
        productId,
      );
      if (existing?.status === 'active') {
        blocked.push({ ...item, reason: 'already_listed' });
        continue;
      }
      grantable.push({ ...item, existing });
    }
    return { grantable, blocked };
  };

  if (input.preview) {
    const { grantable, blocked } = await run(db);
    return {
      preview: {
        grantable: grantable.map(({ existing: _existing, ...item }) => item),
        blocked,
      },
    };
  }

  const result = await withTransaction(db, async (conn) => {
    if (!(await repo.isOwner(conn, input.sourceBusinessId, actor.userId))) throw notFound();
    const { grantable, blocked } = await run(conn);
    for (const item of grantable) {
      if (item.existing)
        await repo.reactivateGrant(conn, m.businessId, item.existing.id, actor.userId);
      else
        await repo.insertGrant(
          conn,
          m.businessId,
          input.sourceBusinessId,
          item.productId,
          actor.userId,
        );
    }
    if (grantable.length > 0) {
      const metadata = {
        storeBusinessId: m.businessId,
        sourceBusinessId: input.sourceBusinessId,
        productIds: grantable.map((g) => g.productId).join(','),
      };
      await audit(
        conn,
        actor,
        m.businessId,
        'storefront.listings_granted',
        'store_listing',
        null,
        metadata,
      );
      await audit(
        conn,
        actor,
        input.sourceBusinessId,
        'storefront.listings_granted',
        'store_listing',
        null,
        metadata,
      );
    }
    return {
      granted: grantable.map(({ existing: _existing, ...item }) => item),
      blocked,
    };
  });
  return result;
}

function listingState(row) {
  if (row.status === 'revoked') return { state: 'revoked', blockedReason: null };
  if (!Number(row.grant_effective)) return { state: 'blocked', blockedReason: 'rights_lost' };
  if (row.product_status !== 'active') return { state: 'blocked', blockedReason: 'archived' };
  return { state: 'active', blockedReason: null };
}

function listingShape(row, assignments) {
  return {
    id: String(row.id),
    productId: String(row.product_id),
    stockOwner: { id: String(row.source_business_id), name: row.source_name },
    sku: row.sku,
    name: row.name,
    category: row.category,
    brand: row.brand,
    price: row.price,
    stockQty: Number(row.stock_qty),
    options: parseJson(row.variant_options),
    status: row.status,
    ...listingState(row),
    published: Boolean(row.published),
    slug: row.slug,
    publishedAt: iso(row.published_at),
    // Photos belong to the source business; they are served publicly only once published.
    image: row.published && row.storage_key ? { url: publicMediaUrl(row.storage_key) } : null,
    collectionIds: assignments?.collectionIds ?? [],
    pageLinkIds: assignments?.pageLinkIds ?? [],
  };
}

async function listingAssignments(db, storeBusinessId, listingIds) {
  const { collections, pages } = await repo.listAssignments(db, storeBusinessId, listingIds);
  const map = new Map(listingIds.map((id) => [id, { collectionIds: [], pageLinkIds: [] }]));
  for (const r of collections)
    map.get(String(r.listing_id))?.collectionIds.push(String(r.collection_id));
  for (const r of pages) map.get(String(r.listing_id))?.pageLinkIds.push(String(r.link_id));
  return map;
}

export async function listListings(db, m, query) {
  const { rows, total } = await repo.listGrantedListings(db, m.businessId, query);
  const assignments = await listingAssignments(
    db,
    m.businessId,
    rows.map((r) => String(r.id)),
  );
  return {
    items: rows.map((r) => listingShape(r, assignments.get(String(r.id)))),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

async function getListing(db, m, listingId) {
  const row = await repo.findListing(db, m.businessId, listingId);
  const assignments = await listingAssignments(db, m.businessId, [listingId]);
  return listingShape(row, assignments.get(listingId));
}

async function freeListingSlug(conn, storeBusinessId, row) {
  const base =
    normalizeSlug(row.name).slice(0, 150).replace(/-+$/, '') ||
    normalizeSlug(row.sku).slice(0, 150).replace(/-+$/, '') ||
    `item-${row.id}`;
  for (let n = 1; n <= 50; n += 1) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    if (
      !(await repo.storeSlugTaken(conn, storeBusinessId, candidate, { exceptListingId: row.id }))
    ) {
      return candidate;
    }
  }
  return `${base}-l${row.id}`;
}

const listingSlugTaken = () =>
  new AppError(409, 'SLUG_TAKEN', 'Another product already uses this address.', {
    issues: [{ location: 'body', path: 'slug', message: 'This address is already taken.' }],
  });

/** Publishes or hides one granted listing, inside the caller's transaction. */
async function publishListing(conn, m, row, { published, slug: requestedSlug }) {
  if (published) {
    const { state, blockedReason } = listingState(row);
    if (state === 'revoked') {
      throw new AppError(409, 'LISTING_REVOKED', 'This item was removed from the store.');
    }
    if (state === 'blocked') {
      throw new AppError(
        409,
        'LISTING_BLOCKED',
        blockedReason === 'archived'
          ? 'The source business archived this product.'
          : 'The owner rights behind this item changed. Remove it and add it again.',
      );
    }
  }
  let slug = requestedSlug ?? row.slug;
  if (
    requestedSlug &&
    (await repo.storeSlugTaken(conn, m.businessId, requestedSlug, { exceptListingId: row.id }))
  ) {
    throw listingSlugTaken();
  }
  if (published && !slug) slug = await freeListingSlug(conn, m.businessId, row);
  try {
    await repo.setListingPublished(conn, m.businessId, row.id, { published, slug });
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY') throw listingSlugTaken();
    throw error;
  }
}

export async function updateListing(db, m, actor, listingId, input) {
  await withTransaction(db, async (conn) => {
    const row = await repo.findListing(conn, m.businessId, listingId, { forUpdate: true });
    // Own-SKU rows are internal; they are edited through the product.
    if (!row || String(row.source_business_id) === m.businessId) throw notFound();
    if (row.status === 'revoked' && (input.collectionIds || input.pageLinkIds)) {
      throw new AppError(409, 'LISTING_REVOKED', 'This item was removed from the store.');
    }
    if (input.published !== undefined || input.slug !== undefined) {
      await publishListing(conn, m, row, {
        published: input.published ?? Boolean(row.published),
        slug: input.slug,
      });
    }
    await validateAssignments(conn, m.businessId, input);
    await replaceAssignments(conn, m.businessId, listingId, input);
    await audit(
      conn,
      actor,
      m.businessId,
      'storefront.listing_updated',
      'store_listing',
      listingId,
      {
        fields: Object.keys(input).join(','),
        ...(input.published !== undefined ? { published: input.published } : {}),
      },
    );
  });
  return { listing: await getListing(db, m, listingId) };
}

/**
 * Ends a grant: the item leaves the store at once and new sales are refused. The source
 * product, its stock and any earlier orders are untouched; assignments are kept for history.
 */
export async function revokeListing(db, m, actor, listingId) {
  await withTransaction(db, async (conn) => {
    const row = await repo.findListing(conn, m.businessId, listingId, { forUpdate: true });
    if (!row || String(row.source_business_id) === m.businessId) throw notFound();
    if (row.status === 'revoked') return;
    await repo.revokeListing(conn, m.businessId, listingId, actor.userId);
    const metadata = {
      storeBusinessId: m.businessId,
      sourceBusinessId: String(row.source_business_id),
      productId: String(row.product_id),
      sku: row.sku,
    };
    await audit(
      conn,
      actor,
      m.businessId,
      'storefront.listing_revoked',
      'store_listing',
      listingId,
      metadata,
    );
    await audit(
      conn,
      actor,
      row.source_business_id,
      'storefront.listing_revoked',
      'store_listing',
      listingId,
      metadata,
    );
  });
  return { listing: await getListing(db, m, listingId) };
}

// ---------------------------------------------------------------------------------------------
// Bulk actions over own products and granted listings

async function generateOwnSlug(conn, storeBusinessId, product) {
  const base =
    normalizeSlug(product.name).slice(0, 150).replace(/-+$/, '') ||
    normalizeSlug(product.sku).slice(0, 150).replace(/-+$/, '') ||
    `item-${product.id}`;
  for (let n = 1; n <= 50; n += 1) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    if (
      !(await repo.storeSlugTaken(conn, storeBusinessId, candidate, {
        exceptProductId: product.id,
      }))
    ) {
      return candidate;
    }
  }
  return `${base}-${product.id}`;
}

/**
 * Applies one action to up to 100 items. Each item succeeds or is reported with a reason; with
 * preview the same checks run and nothing is written.
 */
export async function bulkUpdate(db, m, actor, input) {
  const work = async (conn) => {
    await validateAssignments(conn, m.businessId, input);
    const results = [];
    for (const item of input.items) {
      const ref = item.productId ? { productId: item.productId } : { listingId: item.listingId };
      if (item.productId) {
        const product = await storeRepo.lockProduct(conn, m.businessId, item.productId);
        if (!product) {
          results.push({ ...ref, ok: false, reason: 'not_found' });
          continue;
        }
        const named = { ...ref, name: product.name };
        if (input.action === 'publish' && product.status !== 'active') {
          results.push({ ...named, ok: false, reason: 'not_active' });
          continue;
        }
        if (!input.preview) {
          if (input.action === 'assign') {
            const listingId = await repo.ensureOwnListing(conn, m.businessId, item.productId);
            await repo.addCollectionsToListing(
              conn,
              m.businessId,
              listingId,
              input.collectionIds ?? [],
            );
            await repo.addPagesToListing(conn, m.businessId, listingId, input.pageLinkIds ?? []);
          } else {
            const visible = input.action === 'publish';
            const slug =
              product.slug ?? (visible ? await generateOwnSlug(conn, m.businessId, product) : null);
            await storeRepo.updateProductStorefront(conn, m.businessId, item.productId, {
              slug,
              visible,
            });
          }
        }
        results.push({ ...named, ok: true });
        continue;
      }
      const row = await repo.findListing(conn, m.businessId, item.listingId, { forUpdate: true });
      if (!row || String(row.source_business_id) === m.businessId) {
        results.push({ ...ref, ok: false, reason: 'not_found' });
        continue;
      }
      const named = { ...ref, name: row.name };
      const { state, blockedReason } = listingState(row);
      if (state === 'revoked') {
        results.push({ ...named, ok: false, reason: 'revoked' });
        continue;
      }
      if (input.action === 'publish' && state === 'blocked') {
        results.push({ ...named, ok: false, reason: blockedReason });
        continue;
      }
      if (!input.preview) {
        if (input.action === 'assign') {
          await repo.addCollectionsToListing(
            conn,
            m.businessId,
            item.listingId,
            input.collectionIds ?? [],
          );
          await repo.addPagesToListing(conn, m.businessId, item.listingId, input.pageLinkIds ?? []);
        } else {
          await publishListing(conn, m, row, { published: input.action === 'publish' });
        }
      }
      results.push({ ...named, ok: true });
    }
    return results;
  };

  if (input.preview) {
    return { preview: true, results: await work(db) };
  }
  const results = await withTransaction(db, async (conn) => {
    const done = await work(conn);
    await audit(conn, actor, m.businessId, 'storefront.bulk_updated', 'storefront', m.businessId, {
      action: input.action,
      succeeded: done.filter((r) => r.ok).length,
      failed: done.filter((r) => !r.ok).length,
      collectionIds: (input.collectionIds ?? []).join(','),
      pageLinkIds: (input.pageLinkIds ?? []).join(','),
    });
    return done;
  });
  return { preview: false, results };
}
