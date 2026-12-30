import { rateLimit } from 'express-rate-limit';
import { AppError } from '../../shared/errors.js';
import {
  adminProductsQuery,
  businessParams,
  productParams,
  publicCatalogQuery,
  publicProductParams,
  publicStoreParams,
  publicStoreQuery,
  settingsBody,
  statusBody,
} from './storefront.schemas.js';
import {
  clearCustomerCookie,
  currentShopper,
  customerUnauthenticated,
} from '../storeAccounts/customerSession.js';
import * as checkout from './checkout.service.js';
import { placeOrderBody, quoteBody, trackBody } from './checkout.schemas.js';
import * as service from './storefront.service.js';
import {
  bulkBody,
  collectionBody,
  collectionParams,
  collectionUpdateBody,
  familyBody,
  familyParams,
  familyUpdateBody,
  grantBody,
  linkParams,
  listingParams,
  listingsQuery,
  listingUpdateBody,
  pageLinkBody,
  pageLinkUpdateBody,
  productStoreBody,
  sourceParams,
  sourceProductsQuery,
} from './shared.schemas.js';
import * as shared from './shared.service.js';
import { baseBody, draftBody, previewBody, publishBody, revisionParams } from './theme.schema.js';
import * as theme from './theme.service.js';

/**
 * Tells signed-in staff to refresh, after the order is committed. Identifiers only, in the
 * existing per-business rooms; a supplying business is not told which order it was.
 */
function announceOrder(realtime, { businessId, orderId, suppliers }) {
  const send = (id, extra) =>
    realtime?.io?.to(`inbox:${id}`).emit('orders:updated', { businessId: id, ...extra });
  send(businessId, { orderId });
  for (const id of suppliers) send(id, {});
}

const actor = (req) => ({ userId: req.auth.userId, requestId: req.id });

/**
 * Storefront administration (tenant from membership) and the public storefront API (tenant
 * from a published slug only). Owners manage store settings and publishing; owners and managers
 * publish products; public routes return strict DTOs for published content only.
 * Guest checkout (quote, order, track) is public too, behind the app-wide Origin and CSRF
 * checks, with its own per-IP limits and no caching.
 * @param {{ db: import('../../db/pool.js').PgPool, config: import('../../config/env.js').AppConfig }} deps
 */
export function storefrontRoutes({ db, config, realtime }) {
  const base = '/businesses/:businessId/storefront';
  const publicLimit = rateLimit({
    windowMs: 60_000,
    limit: 120,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler(req, res, next) {
      next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.'));
    },
  });
  const publicCache = (res) => res.set('Cache-Control', 'public, max-age=30');
  const limit = (windowMs, max) =>
    rateLimit({
      windowMs,
      limit: max,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler(req, res, next) {
        next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.'));
      },
    });
  const quoteLimit = limit(60_000, 60);
  const orderLimit = limit(600_000, config.commerce.checkoutOrdersPer10Min);
  const trackLimit = limit(60_000, 30);
  const noStore = (res) => res.set('Cache-Control', 'no-store');

  return [
    {
      method: 'get',
      path: base,
      access: 'business',
      capability: 'storefront.read',
      schemas: { params: businessParams },
      async handler(req, res) {
        res.json(await service.getAdminStorefront(db, req.membership));
      },
    },
    {
      method: 'put',
      path: base,
      access: 'business',
      capability: 'storefront.manage',
      schemas: { params: businessParams, body: settingsBody },
      async handler(req, res) {
        res.json(await service.saveSettings(db, req.membership, actor(req), req.valid.body));
      },
    },
    {
      method: 'patch',
      path: `${base}/status`,
      access: 'business',
      capability: 'storefront.manage',
      schemas: { params: businessParams, body: statusBody },
      async handler(req, res) {
        res.json(await service.setStatus(db, req.membership, actor(req), req.valid.body.status));
      },
    },
    {
      method: 'get',
      path: `${base}/products`,
      access: 'business',
      capability: 'storefront.read',
      schemas: { params: businessParams, query: adminProductsQuery },
      async handler(req, res) {
        res.json(await service.listAdminProducts(db, req.membership, req.valid.query));
      },
    },
    {
      method: 'patch',
      path: `${base}/products/:productId`,
      access: 'business',
      capability: 'products.write',
      schemas: { params: productParams, body: productStoreBody },
      async handler(req, res) {
        res.json({
          product: await service.updateProductStorefront(
            db,
            req.membership,
            actor(req),
            req.valid.params.productId,
            req.valid.body,
          ),
        });
      },
    },

    ...sharedStoreRoutes({ db, config, base }),
    ...editorRoutes({ db, base }),

    // Public storefront API
    {
      method: 'get',
      path: '/storefronts/:slug',
      access: 'public',
      limits: [publicLimit],
      schemas: { params: publicStoreParams, query: publicStoreQuery },
      async handler(req, res) {
        // Revalidated on every visit (the ETag makes that cheap), so a published theme or
        // setting shows at once instead of after a cache lifetime (Commerce 2.2 E01B).
        res.set('Cache-Control', 'public, no-cache');
        res.json(
          await service.getPublicStore(db, req.valid.params.slug, {
            ref: req.valid.query.ref ?? null,
          }),
        );
      },
    },
    {
      method: 'get',
      path: '/storefronts/:slug/products',
      access: 'public',
      limits: [publicLimit],
      schemas: { params: publicStoreParams, query: publicCatalogQuery },
      async handler(req, res) {
        publicCache(res);
        res.json(await service.listPublicCatalog(db, req.valid.params.slug, req.valid.query));
      },
    },
    {
      method: 'get',
      path: '/storefronts/:slug/facets',
      access: 'public',
      limits: [publicLimit],
      schemas: { params: publicStoreParams },
      async handler(req, res) {
        publicCache(res);
        res.json(await service.getPublicFacets(db, req.valid.params.slug));
      },
    },
    {
      method: 'get',
      path: '/storefronts/:slug/products/:productSlug',
      access: 'public',
      limits: [publicLimit],
      schemas: { params: publicProductParams },
      async handler(req, res) {
        publicCache(res);
        const { slug, productSlug } = req.valid.params;
        res.json(await service.getPublicProduct(db, slug, productSlug));
      },
    },

    // Checkout (COD only), signed in or as a guest where the store allows it
    {
      method: 'post',
      path: '/storefronts/:slug/checkout/quote',
      access: 'public',
      limits: [quoteLimit],
      schemas: { params: publicStoreParams, body: quoteBody },
      async handler(req, res) {
        noStore(res);
        const { slug } = req.valid.params;
        const { customer } = await currentShopper(db, config, req, slug);
        res.json(await checkout.quoteCart(db, slug, req.valid.body, customer));
      },
    },
    {
      method: 'post',
      path: '/storefronts/:slug/orders',
      access: 'public',
      limits: [orderLimit],
      schemas: { params: publicStoreParams, body: placeOrderBody },
      async handler(req, res) {
        noStore(res);
        const { slug } = req.valid.params;
        const { customer, ended } = await currentShopper(db, config, req, slug);
        // Someone who believes they are signed in must not end up with an order that is missing
        // from their account, so an ended session is reported instead of ordering as a guest.
        if (ended) {
          clearCustomerCookie(res, config, slug);
          throw customerUnauthenticated();
        }
        const { status, body, placed } = await checkout.placeStoreOrder(db, slug, req.valid.body, {
          requestId: req.id,
          trackingTtlDays: config.commerce.trackingTtlDays,
          customer,
        });
        if (placed) announceOrder(realtime, placed);
        res.status(status).json(body);
      },
    },
    {
      method: 'post',
      path: '/storefronts/:slug/orders/track',
      access: 'public',
      limits: [trackLimit],
      schemas: { params: publicStoreParams, body: trackBody },
      async handler(req, res) {
        noStore(res);
        res.json(await checkout.trackOrder(db, req.valid.params.slug, req.valid.body.token));
      },
    },
  ];
}

/**
 * Commerce 2.2 administration of the selling store. Page links and listing grants are
 * owner-only (storefront.manage) and the service also requires owner rights on the other
 * business. Collections, variant groups, assignments and publishing follow products.write.
 */
function sharedStoreRoutes({ db, config, base }) {
  const route = (method, path, capability, schemas, run, status = 200) => ({
    method,
    path: `${base}${path}`,
    access: 'business',
    capability,
    schemas,
    async handler(req, res) {
      const result = await run(req);
      if (result === undefined) res.status(204).end();
      else res.status(status).json(result);
    },
  });
  const v = (req) => req.valid;
  return [
    route('get', '/pages', 'storefront.read', { params: businessParams }, (req) =>
      shared.listPages(db, req.membership, actor(req)),
    ),
    route(
      'post',
      '/pages',
      'storefront.manage',
      { params: businessParams, body: pageLinkBody },
      (req) => shared.linkPage(db, config, req.membership, actor(req), v(req).body),
    ),
    route(
      'patch',
      '/pages/:linkId',
      'storefront.manage',
      { params: linkParams, body: pageLinkUpdateBody },
      (req) =>
        shared.updatePageLink(db, req.membership, actor(req), v(req).params.linkId, v(req).body),
    ),
    route('post', '/pages/:linkId/verify', 'storefront.manage', { params: linkParams }, (req) =>
      shared.reverifyPage(db, config, req.membership, actor(req), v(req).params.linkId),
    ),
    route('delete', '/pages/:linkId', 'storefront.manage', { params: linkParams }, (req) =>
      shared.revokePage(db, req.membership, actor(req), v(req).params.linkId),
    ),

    route('get', '/collections', 'storefront.read', { params: businessParams }, (req) =>
      shared.listCollections(db, req.membership),
    ),
    route(
      'post',
      '/collections',
      'products.write',
      { params: businessParams, body: collectionBody },
      (req) => shared.createCollection(db, req.membership, actor(req), v(req).body),
      201,
    ),
    route(
      'patch',
      '/collections/:collectionId',
      'products.write',
      { params: collectionParams, body: collectionUpdateBody },
      (req) =>
        shared.updateCollection(
          db,
          req.membership,
          actor(req),
          v(req).params.collectionId,
          v(req).body,
        ),
    ),
    route(
      'delete',
      '/collections/:collectionId',
      'products.write',
      { params: collectionParams },
      (req) => shared.deleteCollection(db, req.membership, actor(req), v(req).params.collectionId),
    ),

    route('get', '/families', 'storefront.read', { params: businessParams }, (req) =>
      shared.listFamilies(db, req.membership),
    ),
    route(
      'post',
      '/families',
      'products.write',
      { params: businessParams, body: familyBody },
      (req) => shared.createFamily(db, req.membership, actor(req), v(req).body),
      201,
    ),
    route(
      'patch',
      '/families/:familyId',
      'products.write',
      { params: familyParams, body: familyUpdateBody },
      (req) =>
        shared.updateFamily(db, req.membership, actor(req), v(req).params.familyId, v(req).body),
    ),
    route('delete', '/families/:familyId', 'products.write', { params: familyParams }, (req) =>
      shared.deleteFamily(db, req.membership, actor(req), v(req).params.familyId),
    ),

    route('get', '/sources', 'storefront.manage', { params: businessParams }, (req) =>
      shared.listSources(db, req.membership, actor(req)),
    ),
    route(
      'get',
      '/sources/:sourceBusinessId/products',
      'storefront.manage',
      { params: sourceParams, query: sourceProductsQuery },
      (req) =>
        shared.listSourceProducts(
          db,
          req.membership,
          actor(req),
          v(req).params.sourceBusinessId,
          v(req).query,
        ),
    ),
    route(
      'post',
      '/listings',
      'storefront.manage',
      { params: businessParams, body: grantBody },
      (req) => shared.grantListings(db, req.membership, actor(req), v(req).body),
    ),
    route(
      'get',
      '/listings',
      'storefront.read',
      { params: businessParams, query: listingsQuery },
      (req) => shared.listListings(db, req.membership, v(req).query),
    ),
    route(
      'patch',
      '/listings/:listingId',
      'products.write',
      { params: listingParams, body: listingUpdateBody },
      (req) =>
        shared.updateListing(db, req.membership, actor(req), v(req).params.listingId, v(req).body),
    ),
    route('delete', '/listings/:listingId', 'storefront.manage', { params: listingParams }, (req) =>
      shared.revokeListing(db, req.membership, actor(req), v(req).params.listingId),
    ),
    route('post', '/bulk', 'products.write', { params: businessParams, body: bulkBody }, (req) =>
      shared.bulkUpdate(db, req.membership, actor(req), v(req).body),
    ),
  ];
}

/**
 * Commerce 2.2 E01B store editor. Owners and managers read, preview and save drafts
 * (storefront.edit), restore an older version or reset to the preset as a new draft; only owners
 * publish (storefront.publish). Every write names the draft it was based on.
 */
function editorRoutes({ db, base }) {
  const path = `${base}/editor`;
  const noStore = (res) => res.set('Cache-Control', 'no-store');
  const route = (method, suffix, capability, schemas, run) => ({
    method,
    path: `${path}${suffix}`,
    access: 'business',
    capability,
    schemas,
    async handler(req, res) {
      noStore(res);
      res.json(await run(req));
    },
  });
  return [
    route('get', '', 'storefront.read', { params: businessParams }, (req) =>
      theme.getEditor(db, req.membership),
    ),
    route('get', '/revisions', 'storefront.read', { params: businessParams }, (req) =>
      theme.listRevisions(db, req.membership),
    ),
    route('put', '/draft', 'storefront.edit', { params: businessParams, body: draftBody }, (req) =>
      theme.saveDraft(db, req.membership, actor(req), req.valid.body),
    ),
    route(
      'post',
      '/preview',
      'storefront.edit',
      { params: businessParams, body: previewBody },
      (req) => service.getPreviewStore(db, req.membership, req.valid.body),
    ),
    route(
      'post',
      '/revisions/:revisionId/restore',
      'storefront.edit',
      { params: revisionParams, body: baseBody },
      (req) =>
        theme.restoreRevision(
          db,
          req.membership,
          actor(req),
          req.valid.params.revisionId,
          req.valid.body,
        ),
    ),
    route('post', '/reset', 'storefront.edit', { params: businessParams, body: baseBody }, (req) =>
      theme.resetToPreset(db, req.membership, actor(req), req.valid.body),
    ),
    route(
      'post',
      '/publish',
      'storefront.publish',
      { params: businessParams, body: publishBody },
      (req) => theme.publishRevision(db, req.membership, actor(req), req.valid.body),
    ),
  ];
}
