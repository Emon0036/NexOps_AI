import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import express, { Router } from 'express';
import { SLUG_PATTERN } from '../modules/storefront/storefront.schemas.js';
import { getPublicPost } from '../modules/storeContent/content.service.js';
import { getPublicProduct, getPublicStore } from '../modules/storefront/storefront.service.js';

/**
 * Optional single-host deployment (Commerce E08). When WEB_DIST_DIR points at the built frontend,
 * the API process also serves the app:
 *   - hashed /assets/* files with a one-year immutable cache (scripts and styles compressed), other
 *     public files with revalidation;
 *   - every other GET outside /api and /socket.io returns index.html (history fallback);
 *   - public store pages get server-rendered title, description, canonical and Open Graph tags,
 *     so link previews and crawlers that do not run JavaScript see the store, not the app shell.
 * Without WEB_DIST_DIR nothing changes: the frontend is deployed as static files elsewhere.
 */

// The document CSP. The API keeps helmet's deny-all policy; only HTML from here gets this one.
// Fonts, scripts and styles are all bundled, so nothing loads from another origin.
export const DOCUMENT_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  // React writes style properties through the CSSOM, which CSP does not restrict; the inline
  // allowance covers the few style attributes some components set while hydrating.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

// The store editor's preview page is framed by the signed-in editor on the same origin
// (Commerce 2.2 E01B); every other document still refuses to be framed.
export const PREVIEW_DOCUMENT_CSP = DOCUMENT_CSP.replace(
  "frame-ancestors 'none'",
  "frame-ancestors 'self'",
);
const isPreviewPage = (pathname) => /^\/store-preview\/\d+\/?$/.test(pathname);

const PRIVATE_STORE_PAGES = /^(cart|checkout|orders|account|wishlist|newsletter)(\/|$)/;
const isSlug = (value, max) => value.length <= max && SLUG_PATTERN.test(value);

/** Escapes text for an HTML attribute or text node. */
export function escapeHtml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

const clip = (text, max) => {
  const clean = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
};

/**
 * Builds the head tags for one page. `meta.image` is an absolute URL or null.
 * @param {{ title: string, description?: string, url?: string, image?: string | null, type?: string, noindex?: boolean }} meta
 */
export function renderHead(meta) {
  const tags = [`<title>${escapeHtml(meta.title)}</title>`];
  if (meta.description)
    tags.push(`<meta name="description" content="${escapeHtml(meta.description)}" />`);
  if (meta.noindex) tags.push('<meta name="robots" content="noindex" />');
  if (meta.url) {
    tags.push(`<link rel="canonical" href="${escapeHtml(meta.url)}" />`);
    tags.push(`<meta property="og:url" content="${escapeHtml(meta.url)}" />`);
    tags.push(`<meta property="og:type" content="${escapeHtml(meta.type ?? 'website')}" />`);
    tags.push(`<meta property="og:title" content="${escapeHtml(meta.title)}" />`);
    if (meta.description)
      tags.push(`<meta property="og:description" content="${escapeHtml(meta.description)}" />`);
    if (meta.image) tags.push(`<meta property="og:image" content="${escapeHtml(meta.image)}" />`);
    tags.push(
      `<meta name="twitter:card" content="${meta.image ? 'summary_large_image' : 'summary'}" />`,
    );
  }
  return tags.join('\n    ');
}

/** Replaces the shell's title and description with the page's head tags. */
export function injectHead(shell, head) {
  return (
    shell
      .replace(/<title>[\s\S]*?<\/title>/, '')
      .replace(/<meta\s+name="description"[^>]*>/, '')
      // A function, so "$&" or "$'" in a store's own text is not read as a replacement pattern.
      .replace('</head>', () => `  ${head}\n  </head>`)
  );
}

/**
 * Resolves share metadata for a path under /store. Unknown stores and products return a 404
 * status with noindex; the app still renders its own not-found page.
 */
export async function storeMeta(db, origin, pathname) {
  const [, slug, ...rest] = pathname.split('/').filter(Boolean);
  const sub = rest.join('/');
  if (!slug || !isSlug(slug, 48))
    return { status: 404, meta: { title: 'Store not found', noindex: true } };
  let store;
  try {
    ({ store } = await getPublicStore(db, slug));
  } catch (error) {
    if (error?.status === 404)
      return { status: 404, meta: { title: 'Store not found', noindex: true } };
    throw error;
  }
  const absolute = (url) => (url ? new URL(url, origin).href : null);
  const storeImage = absolute(store.hero?.url ?? store.logo?.url);
  const base = `${origin}/store/${slug}`;
  const productMatch = /^products\/([^/]+)$/.exec(sub);
  if (productMatch) {
    const productSlug = productMatch[1];
    if (!isSlug(productSlug, 160))
      return { status: 404, meta: { title: `Page not found | ${store.name}`, noindex: true } };
    try {
      const { product } = await getPublicProduct(db, slug, productSlug);
      return {
        status: 200,
        meta: {
          title: `${product.name} | ${store.name}`,
          description: clip(product.description || `${product.name} from ${store.name}`, 200),
          url: `${base}/products/${productSlug}`,
          image: absolute(product.images[0]?.url) ?? storeImage,
          type: 'product',
        },
      };
    } catch (error) {
      if (error?.status === 404)
        return { status: 404, meta: { title: `Page not found | ${store.name}`, noindex: true } };
      throw error;
    }
  }
  const description = clip(store.tagline || store.heroBody || `Shop ${store.name}`, 200);
  if (PRIVATE_STORE_PAGES.test(sub))
    return { status: 200, meta: { title: store.name, description, noindex: true } };
  const journalMatch = /^journal\/([^/]+)$/.exec(sub);
  if (journalMatch) {
    const notFound = {
      status: 404,
      meta: { title: `Page not found | ${store.name}`, noindex: true },
    };
    if (!isSlug(journalMatch[1], 80)) return notFound;
    try {
      const { post } = await getPublicPost(db, slug, journalMatch[1]);
      return {
        status: 200,
        meta: {
          title: `${post.title} | ${store.name}`,
          description: clip(post.body, 200),
          url: `${base}/${sub}`,
          image: storeImage,
          type: 'article',
        },
      };
    } catch (error) {
      if (error?.status === 404) return notFound;
      throw error;
    }
  }
  const titles = Object.fromEntries(
    Object.entries({
      '': null,
      products: 'Products',
      contact: 'Contact',
      about: 'About',
      faq: 'Questions and answers',
      journal: 'Journal',
      'pages/shipping': 'Shipping policy',
      'pages/returns': 'Returns policy',
      'pages/privacy': 'Privacy policy',
    }).map(([page, title]) => [page, title ? `${title} | ${store.name}` : store.name]),
  );
  return {
    status: 200,
    meta: {
      title: titles[sub] ?? store.name,
      description,
      url: sub in titles ? `${base}${sub ? `/${sub}` : ''}` : undefined,
      image: storeImage,
    },
  };
}

const compressors = {
  br: (body) =>
    promisify(brotliCompress)(body, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: 9,
        [constants.BROTLI_PARAM_SIZE_HINT]: body.length,
      },
    }),
  gzip: (body) => promisify(gzip)(body, { level: 9 }),
};

/**
 * Serves the built scripts and styles compressed. Only file names found at startup are accepted,
 * and each is compressed once per encoding and kept in memory (well under a megabyte in all).
 * Anything else, or a client without br/gzip, falls through to the plain static files.
 */
export function compressedAssets(distDir) {
  const dir = path.join(distDir, 'assets');
  const names = new Set(
    existsSync(dir) ? readdirSync(dir).filter((name) => /\.(js|css)$/.test(name)) : [],
  );
  const cache = new Map();
  return async (req, res, next) => {
    const name = req.path.slice('/assets/'.length);
    if (!['GET', 'HEAD'].includes(req.method) || !req.path.startsWith('/assets/')) return next();
    if (!names.has(name)) return next();
    res.vary('Accept-Encoding');
    const encoding = req.acceptsEncodings('br', 'gzip');
    if (!compressors[encoding]) return next();
    const key = `${encoding}:${name}`;
    try {
      if (!cache.has(key))
        cache.set(key, readFile(path.join(dir, name)).then(compressors[encoding]));
      const body = await cache.get(key);
      res
        .type(path.extname(name))
        .set({
          'Content-Encoding': encoding,
          'Cache-Control': 'public, max-age=31536000, immutable',
        })
        .send(body);
    } catch {
      cache.delete(key);
      next();
    }
  };
}

/**
 * @param {{ config: import('../config/env.js').AppConfig, db: import('../db/pool.js').PgPool, logger?: import('pino').Logger }} deps
 * @returns {import('express').Router | null}
 */
export function createWebHost({ config, db, logger }) {
  const distDir = config.web?.distDir;
  if (!distDir) return null;
  const indexFile = path.join(distDir, 'index.html');
  // Fail closed at startup rather than serving 404s for every page.
  if (!existsSync(indexFile)) throw new Error(`WEB_DIST_DIR has no index.html (${distDir})`);
  const shell = readFileSync(indexFile, 'utf8');

  const router = Router();
  router.use(compressedAssets(distDir));
  router.use(
    express.static(distDir, {
      index: false,
      redirect: false,
      setHeaders(res, filePath) {
        const immutable = filePath.startsWith(path.join(distDir, 'assets') + path.sep);
        res.setHeader(
          'Cache-Control',
          immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate',
        );
      },
    }),
  );

  router.get(/.*/, async (req, res, next) => {
    if (/^\/(api|socket\.io)(\/|$)/.test(req.path)) return next();
    // Missing hashed assets must 404, not return HTML that the browser would try to execute.
    if (/^\/assets\//.test(req.path) || path.extname(req.path)) return next();
    let status = 200;
    let head = null;
    if (req.path === '/store' || req.path.startsWith('/store/')) {
      try {
        const result = await storeMeta(db, config.appOrigin, req.path);
        status = result.status;
        head = renderHead(result.meta);
      } catch (error) {
        // Metadata is best effort: a database hiccup still serves the app shell.
        logger?.warn({ err: { code: error?.code } }, 'store metadata unavailable');
      }
    }
    res
      .status(status)
      .set({
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
        'Content-Security-Policy': isPreviewPage(req.path) ? PREVIEW_DOCUMENT_CSP : DOCUMENT_CSP,
        ...(isPreviewPage(req.path) ? { 'X-Frame-Options': 'SAMEORIGIN' } : {}),
      })
      .send(head ? injectHead(shell, head) : shell);
  });
  return router;
}
