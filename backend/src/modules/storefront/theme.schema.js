import { z } from 'zod';
import { idSchema } from '../operations/operations.schemas.js';
import { accentTextColor, contrastRatio } from './color.js';

/**
 * Commerce 2.2 E01B: the typed, versioned store theme document.
 *
 * - Plain data only: every field is a typed value, an enum token or a short plain-text string.
 *   There is no field for HTML, CSS, scripts, SQL or free-form attributes, unknown keys are
 *   rejected at every level and text may not contain angle brackets or control characters.
 * - Catalog items, collections, Pages and images are referenced by ID and resolved on every
 *   read, so prices, stock and visibility always come from the catalog and its grants.
 * - `theme` holds the owner's explicit overrides only. Anything left out uses the NOVARA preset,
 *   so "reset" means an empty override set and the default sections.
 * - Every section, slide, tile and link has a stable ID chosen by the editor.
 * - A `sale` block holds text only. Offers and their end times come from the store's active
 *   promotions on every read, so it can never advertise something checkout does not honour.
 */

export const THEME_SCHEMA_VERSION = 1;
export const MAX_DOCUMENT_BYTES = 64 * 1024;
export const MAX_SECTIONS = 30;
export const MAX_PRODUCT_SECTIONS = 8;
export const LOCALES = ['en', 'bn'];

/** Self-hosted, approved typefaces (E02 adds the NOVARA display fonts to this list). */
export const THEME_FONTS = [
  'fraunces',
  'plus-jakarta-sans',
  'caveat',
  'newsreader',
  'inter',
  'hind-siliguri',
];
export const COLOR_MODES = ['light', 'dark', 'system'];
export const SPACING = ['compact', 'comfortable', 'airy'];
export const BUTTON_SHAPES = ['square', 'soft', 'pill'];
export const PHOTO_CROPS = ['portrait', 'square', 'landscape'];
export const DENSITIES = ['compact', 'comfortable', 'spacious'];
export const FOCUS_POINTS = ['center', 'top', 'bottom', 'left', 'right'];
export const BENEFIT_ICONS = ['truck', 'shield', 'refresh', 'chat', 'leaf', 'gift', 'card', 'star'];
export const INFO_PAGES = ['shipping', 'returns', 'privacy', 'contact', 'track'];
export const POLICY_PAGES = ['shipping', 'returns', 'privacy'];
export const SECTION_TYPES = [
  'sale',
  'reviews',
  'newsletter',
  'hero',
  'categoryTiles',
  'productCollection',
  'promo',
  'benefits',
  'gallery',
  'delivery',
  'contact',
  'policies',
];

/**
 * NOVARA tokens as the reference page computes them (the last :root and body.dark blocks of
 * reference/NOVARA-source.txt win over the first). Ink, muted, line and
 * soft follow the mode; owners may override paper, surface and accent per mode.
 */
export const PRESET = Object.freeze({
  light: {
    paper: '#faf5ec',
    surface: '#fffdf8',
    soft: '#f3ebdc',
    ink: '#262019',
    muted: '#6f6455',
    line: '#e2d4bc',
    accent: '#b4471f',
  },
  dark: {
    paper: '#171310',
    surface: '#26201a',
    soft: '#201913',
    ink: '#f5efe4',
    muted: '#c4b8a6',
    line: '#3d342a',
    accent: '#b4471f',
  },
  headingFont: 'fraunces',
  bodyFont: 'plus-jakarta-sans',
  mode: 'light',
  spacing: 'comfortable',
  buttonShape: 'pill',
  photoCrop: 'landscape',
  density: 'comfortable',
});

// ---------------------------------------------------------------------------------------------
// Building blocks

// Angle brackets and control characters other than tab and newlines (built from code points so
// the pattern itself holds no control characters).
const UNSAFE_TEXT = new RegExp(
  '[<>' +
    String.fromCharCode(0) +
    '-' +
    String.fromCharCode(8) +
    String.fromCharCode(11, 12) +
    String.fromCharCode(14) +
    '-' +
    String.fromCharCode(31) +
    String.fromCharCode(127) +
    ']',
);
const SCRIPT_SCHEME = /(javascript|vbscript)\s*:/i;

/** Plain text: no markup characters, control characters or script URLs. */
const plain = (max, { multiline = false } = {}) =>
  z
    .string()
    .max(max, `Use at most ${max} characters.`)
    .transform((value) => value.trim())
    .refine((value) => !UNSAFE_TEXT.test(value) && (multiline || !/[\r\n\t]/.test(value)), {
      message: 'Use plain text only; formatting characters such as < and > are not allowed.',
    })
    .refine((value) => !SCRIPT_SCHEME.test(value), {
      message: 'Links and code are not allowed here.',
    });

/** Translated copy: English and/or Bangla. `required` needs at least one language filled in. */
const copy = (max, { required = false, multiline = false } = {}) =>
  z
    .strictObject({
      en: plain(max, { multiline }).optional(),
      bn: plain(max, { multiline }).optional(),
    })
    .refine((value) => !required || Boolean(value.en || value.bn), {
      message: 'Enter this text in at least one language.',
    });

const emptyCopy = () => ({});
const optionalCopy = (max, options) => copy(max, options).optional().default(emptyCopy);

const stableId = z
  .string()
  .regex(/^[a-z][a-z0-9]{5,23}$/, 'Invalid ID: use 6–24 lowercase letters and digits.');

const hex = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #b4471f.')
  .transform((value) => value.toLowerCase());

const httpsUrl = z
  .string()
  .trim()
  .max(300, 'Use at most 300 characters.')
  .refine(
    (value) => {
      try {
        const url = new URL(value);
        return (
          url.protocol === 'https:' &&
          !url.username &&
          !url.password &&
          url.hostname.includes('.') &&
          !UNSAFE_TEXT.test(value)
        );
      } catch {
        return false;
      }
    },
    { message: 'Use a full https:// address.' },
  );

const uniqueList = (item, { min = 0, max, label = 'items' }) =>
  z
    .array(item)
    .min(min, min === 1 ? `Add at least one of the ${label}.` : `Add at least ${min} ${label}.`)
    .max(max, `Use at most ${max} ${label}.`);

/** Where a link goes. Catalog targets are IDs resolved on every read. */
export const targetSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('home') }),
  z.strictObject({ type: z.literal('catalog') }),
  z.strictObject({ type: z.literal('category'), category: plain(80).pipe(z.string().min(1)) }),
  z.strictObject({ type: z.literal('collection'), collectionId: idSchema }),
  z.strictObject({ type: z.literal('product'), productId: idSchema }),
  z.strictObject({ type: z.literal('listing'), listingId: idSchema }),
  z.strictObject({ type: z.literal('info'), page: z.enum(INFO_PAGES) }),
  z.strictObject({ type: z.literal('url'), href: httpsUrl }),
]);

const cta = z.strictObject({ label: copy(40, { required: true }), target: targetSchema });

/** An uploaded image with an optional mobile crop, translated alt text and a focal point. */
const imageSchema = z.strictObject({
  mediaId: idSchema,
  mobileMediaId: idSchema.nullable().optional().default(null),
  alt: optionalCopy(160),
  focus: z.enum(FOCUS_POINTS).optional().default('center'),
});

const navChild = z.strictObject({
  id: stableId,
  label: copy(40, { required: true }),
  target: targetSchema,
});
// Navigation is at most two levels deep: a child has no `children` key (strict object).
const navItem = navChild.extend({
  children: uniqueList(navChild, { max: 8, label: 'sub-links' }).optional().default([]),
});

// ---------------------------------------------------------------------------------------------
// Sections

const sectionBase = { id: stableId, hidden: z.boolean().optional().default(false) };

const productRef = z.strictObject({
  kind: z.enum(['product', 'listing']),
  id: idSchema,
});

const productSource = z.discriminatedUnion('type', [
  // Newest items of the whole store; a visitor arriving from a Page sees that Page's items.
  z.strictObject({ type: z.literal('latest') }),
  z.strictObject({
    type: z.literal('products'),
    items: uniqueList(productRef, { min: 1, max: 24, label: 'products' }),
  }),
  z.strictObject({ type: z.literal('collection'), collectionId: idSchema }),
  z.strictObject({ type: z.literal('brand'), brand: plain(80).pipe(z.string().min(1)) }),
  z.strictObject({ type: z.literal('page'), pageLinkId: idSchema }),
]);

const tileSource = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('category'), category: plain(80).pipe(z.string().min(1)) }),
  z.strictObject({ type: z.literal('collection'), collectionId: idSchema }),
]);

export const sectionSchema = z.discriminatedUnion('type', [
  z.strictObject({
    ...sectionBase,
    type: z.literal('hero'),
    slides: uniqueList(
      z.strictObject({
        id: stableId,
        // Empty title and image fall back to the store's hero settings.
        title: optionalCopy(120),
        body: optionalCopy(300, { multiline: true }),
        cta: cta.nullable().optional().default(null),
        image: imageSchema.nullable().optional().default(null),
      }),
      { min: 1, max: 5, label: 'slides' },
    ),
  }),
  z.strictObject({
    ...sectionBase,
    type: z.literal('categoryTiles'),
    title: optionalCopy(80),
    // No tiles means every category of the catalog, in order.
    tiles: uniqueList(
      z.strictObject({
        id: stableId,
        label: optionalCopy(60),
        source: tileSource,
        image: imageSchema.nullable().optional().default(null),
      }),
      { max: 12, label: 'tiles' },
    ),
  }),
  z.strictObject({
    ...sectionBase,
    type: z.literal('productCollection'),
    title: optionalCopy(80),
    source: productSource,
    limit: z.number().int().min(2).max(24).optional().default(8),
  }),
  z.strictObject({
    ...sectionBase,
    type: z.literal('promo'),
    title: copy(120, { required: true }),
    body: optionalCopy(300, { multiline: true }),
    cta: cta.nullable().optional().default(null),
    image: imageSchema.nullable().optional().default(null),
    tone: z.enum(['accent', 'soft']).optional().default('soft'),
  }),
  z.strictObject({
    ...sectionBase,
    type: z.literal('benefits'),
    title: optionalCopy(80),
    items: uniqueList(
      z.strictObject({
        id: stableId,
        icon: z.enum(BENEFIT_ICONS),
        title: copy(60, { required: true }),
        body: optionalCopy(160),
      }),
      { min: 1, max: 6, label: 'benefits' },
    ),
  }),
  z.strictObject({
    ...sectionBase,
    type: z.literal('gallery'),
    title: optionalCopy(80),
    images: uniqueList(
      z.strictObject({
        id: stableId,
        image: imageSchema,
        target: targetSchema.nullable().optional().default(null),
      }),
      { min: 1, max: 12, label: 'images' },
    ),
  }),
  z.strictObject({ ...sectionBase, type: z.literal('delivery'), title: optionalCopy(80) }),
  // E03: the store's running automatic promotions; hidden while there are none.
  z.strictObject({
    ...sectionBase,
    type: z.literal('sale'),
    title: optionalCopy(80),
    body: optionalCopy(300, { multiline: true }),
  }),
  // E02B: published verified reviews and the double opt-in sign-up form.
  z.strictObject({ ...sectionBase, type: z.literal('reviews'), title: optionalCopy(80) }),
  z.strictObject({
    ...sectionBase,
    type: z.literal('newsletter'),
    title: optionalCopy(80),
    body: optionalCopy(300, { multiline: true }),
  }),
  z.strictObject({
    ...sectionBase,
    type: z.literal('contact'),
    title: optionalCopy(80),
    body: optionalCopy(300, { multiline: true }),
    showPhone: z.boolean().optional().default(true),
    showEmail: z.boolean().optional().default(true),
    showAddress: z.boolean().optional().default(true),
  }),
  z.strictObject({
    ...sectionBase,
    type: z.literal('policies'),
    title: optionalCopy(80),
    pages: uniqueList(z.enum(POLICY_PAGES), { min: 1, max: 3, label: 'pages' }),
  }),
]);

// ---------------------------------------------------------------------------------------------
// Document

const paletteOverrides = z.strictObject({
  paper: hex.optional(),
  surface: hex.optional(),
  accent: hex.optional(),
});

const themeOverrides = z.strictObject({
  headingFont: z.enum(THEME_FONTS).optional(),
  bodyFont: z.enum(THEME_FONTS).optional(),
  mode: z.enum(COLOR_MODES).optional(),
  light: paletteOverrides.optional().default({}),
  dark: paletteOverrides.optional().default({}),
  spacing: z.enum(SPACING).optional(),
  buttonShape: z.enum(BUTTON_SHAPES).optional(),
  photoCrop: z.enum(PHOTO_CROPS).optional(),
  density: z.enum(DENSITIES).optional(),
});

const nullableText = (max) => plain(max).nullable().optional().default(null);

const documentShape = z.strictObject({
  schemaVersion: z.literal(THEME_SCHEMA_VERSION),
  preset: z.literal('novara'),
  locales: z
    .strictObject({
      default: z.enum(LOCALES),
      enabled: uniqueList(z.enum(LOCALES), { min: 1, max: 2, label: 'languages' }),
    })
    .refine((value) => value.enabled.includes(value.default), {
      message: 'The default language must be one of the enabled languages.',
      path: ['default'],
    }),
  brand: z.strictObject({
    name: nullableText(120),
    tagline: optionalCopy(160),
    logoMediaId: idSchema.nullable().optional().default(null),
    faviconMediaId: idSchema.nullable().optional().default(null),
  }),
  theme: themeOverrides,
  header: z.strictObject({
    announcement: z.strictObject({
      enabled: z.boolean(),
      text: optionalCopy(140),
      target: targetSchema.nullable().optional().default(null),
    }),
    links: uniqueList(navItem, { max: 8, label: 'links' }),
  }),
  footer: z.strictObject({
    links: uniqueList(navChild, { max: 12, label: 'links' }),
    note: optionalCopy(200),
  }),
  product: z.strictObject({
    showSku: z.boolean(),
    showBrand: z.boolean(),
    showDelivery: z.boolean(),
    showVariants: z.boolean(),
  }),
  checkout: z.strictObject({ note: optionalCopy(200, { multiline: true }) }),
  chat: z.strictObject({ placement: z.enum(['right', 'left']) }),
  // Overrides of the store's contact and policy settings; empty means "use the settings".
  content: z.strictObject({
    contact: z.strictObject({
      email: z.email('Enter a valid email address.').max(254).nullable().optional().default(null),
      phone: nullableText(32),
      address: nullableText(300),
    }),
    policies: z.strictObject({
      shipping: optionalCopy(5000, { multiline: true }),
      returns: optionalCopy(5000, { multiline: true }),
      privacy: optionalCopy(5000, { multiline: true }),
    }),
  }),
  sections: uniqueList(sectionSchema, { max: MAX_SECTIONS, label: 'sections' }),
});

/** Resolved palette for one mode: preset values plus the owner's overrides. */
export function resolvePalette(theme, mode) {
  const base = PRESET[mode];
  const overrides = theme?.[mode] ?? {};
  const palette = { ...base, ...overrides };
  return { ...palette, accentText: accentTextColor(palette.accent) };
}

/** Resolved tokens: the preset with the document's explicit overrides applied. */
export function resolveTokens(theme = {}) {
  const pick = (key) => theme[key] ?? PRESET[key];
  return {
    mode: pick('mode'),
    light: resolvePalette(theme, 'light'),
    dark: resolvePalette(theme, 'dark'),
    headingFont: pick('headingFont'),
    bodyFont: pick('bodyFont'),
    spacing: pick('spacing'),
    buttonShape: pick('buttonShape'),
    photoCrop: pick('photoCrop'),
    density: pick('density'),
  };
}

const round = (n) => Math.round(n * 100) / 100;

/** WCAG checks for every mode a visitor can see; returns problems with document paths. */
export function contrastProblems(theme = {}) {
  const tokens = resolveTokens(theme);
  const modes =
    tokens.mode === 'light' ? ['light'] : tokens.mode === 'dark' ? ['dark'] : ['light', 'dark'];
  const problems = [];
  for (const mode of modes) {
    const p = tokens[mode];
    const checks = [
      ['paper', p.ink, p.paper, 4.5, 'Text on the page background'],
      ['paper', p.muted, p.paper, 4.5, 'Secondary text on the page background'],
      ['surface', p.ink, p.surface, 4.5, 'Text on cards and panels'],
      ['accent', p.accent, p.paper, 3, 'The accent against the page background'],
      ['accent', p.accentText, p.accent, 4.5, 'Button text on the accent'],
    ];
    for (const [field, fg, bg, min, label] of checks) {
      const ratio = contrastRatio(fg, bg);
      if (ratio < min) {
        problems.push({
          path: ['theme', mode, field],
          message: `${label} in ${mode} mode has contrast ${round(ratio)}:1; it needs at least ${min}:1.`,
        });
      }
    }
  }
  return problems;
}

function collectIds(doc) {
  const ids = [];
  const visit = (value, path) => {
    if (Array.isArray(value)) value.forEach((item, i) => visit(item, [...path, i]));
    else if (value && typeof value === 'object') {
      if (typeof value.id === 'string' && /^[a-z]/.test(value.id)) ids.push({ id: value.id, path });
      for (const [key, child] of Object.entries(value)) {
        if (key !== 'items' || !path.includes('source')) visit(child, [...path, key]);
      }
    }
  };
  visit(doc.sections, ['sections']);
  visit(doc.header.links, ['header', 'links']);
  visit(doc.footer.links, ['footer', 'links']);
  return ids;
}

export const themeDocumentSchema = documentShape.superRefine((doc, ctx) => {
  const seen = new Set();
  for (const { id, path } of collectIds(doc)) {
    if (seen.has(id))
      ctx.addIssue({ code: 'custom', path: [...path, 'id'], message: 'This ID is used twice.' });
    seen.add(id);
  }
  doc.sections.forEach((section, i) => {
    if (section.type === 'productCollection' && section.source.type === 'products') {
      const keys = section.source.items.map((item) => `${item.kind}:${item.id}`);
      if (new Set(keys).size !== keys.length) {
        ctx.addIssue({
          code: 'custom',
          path: ['sections', i, 'source', 'items'],
          message: 'Each product can be added once.',
        });
      }
    }
    if (section.type === 'policies' && new Set(section.pages).size !== section.pages.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['sections', i, 'pages'],
        message: 'Each page can be added once.',
      });
    }
  });
  const productSections = doc.sections.filter((s) => s.type === 'productCollection').length;
  if (productSections > MAX_PRODUCT_SECTIONS) {
    ctx.addIssue({
      code: 'custom',
      path: ['sections'],
      message: `Use at most ${MAX_PRODUCT_SECTIONS} product sections.`,
    });
  }
  if (
    doc.header.announcement.enabled &&
    !doc.header.announcement.text.en &&
    !doc.header.announcement.text.bn
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['header', 'announcement', 'text'],
      message: 'Enter the announcement text or turn it off.',
    });
  }
  for (const problem of contrastProblems(doc.theme)) ctx.addIssue({ code: 'custom', ...problem });
});

/** Older stored documents are upgraded here before use (version 1 is current). */
export function upgradeDocument(document) {
  return document;
}

// ---------------------------------------------------------------------------------------------
// Defaults: the NOVARA preset. The home sections reproduce the store's current home page (hero,
// newest items, categories and delivery) with the store's own settings as content.

export function defaultDocument() {
  return {
    schemaVersion: THEME_SCHEMA_VERSION,
    preset: 'novara',
    locales: { default: 'en', enabled: ['en'] },
    brand: { name: null, tagline: {}, logoMediaId: null, faviconMediaId: null },
    theme: { light: {}, dark: {} },
    header: { announcement: { enabled: false, text: {}, target: null }, links: [] },
    footer: { links: [], note: {} },
    product: { showSku: true, showBrand: true, showDelivery: true, showVariants: true },
    checkout: { note: {} },
    chat: { placement: 'right' },
    content: {
      contact: { email: null, phone: null, address: null },
      policies: { shipping: {}, returns: {}, privacy: {} },
    },
    sections: [
      {
        id: 'herodefault',
        type: 'hero',
        hidden: false,
        slides: [{ id: 'slidedefault', title: {}, body: {}, cta: null, image: null }],
      },
      {
        id: 'categoriesdefault',
        type: 'categoryTiles',
        hidden: false,
        title: { en: 'Shop by category', bn: 'ক্যাটাগরি' },
        tiles: [],
      },
      {
        id: 'newestdefault',
        type: 'productCollection',
        hidden: false,
        title: { en: 'New in', bn: 'নতুন এসেছে' },
        source: { type: 'latest' },
        limit: 8,
      },
      {
        id: 'deliverydefault',
        type: 'delivery',
        hidden: false,
        title: { en: 'Delivery', bn: 'ডেলিভারি' },
      },
    ],
  };
}

/** Empty, valid templates the editor adds (it assigns fresh IDs). */
export function sectionTemplates() {
  return {
    hero: {
      type: 'hero',
      hidden: false,
      slides: [{ id: '', title: {}, body: {}, cta: null, image: null }],
    },
    categoryTiles: {
      type: 'categoryTiles',
      hidden: false,
      title: { en: 'Shop by category' },
      tiles: [],
    },
    productCollection: {
      type: 'productCollection',
      hidden: false,
      title: { en: 'Featured' },
      source: { type: 'latest' },
      limit: 8,
    },
    promo: {
      type: 'promo',
      hidden: false,
      title: { en: 'Add a headline' },
      body: {},
      cta: null,
      image: null,
      tone: 'soft',
    },
    benefits: {
      type: 'benefits',
      hidden: false,
      title: {},
      items: [{ id: '', icon: 'truck', title: { en: 'Delivery across the country' }, body: {} }],
    },
    gallery: { type: 'gallery', hidden: false, title: { en: 'Gallery' }, images: [] },
    delivery: { type: 'delivery', hidden: false, title: { en: 'Delivery' } },
    sale: { type: 'sale', hidden: false, title: { en: 'On sale now' }, body: {} },
    reviews: { type: 'reviews', hidden: false, title: { en: 'From verified buyers' } },
    newsletter: { type: 'newsletter', hidden: false, title: { en: 'Get store news' }, body: {} },
    contact: {
      type: 'contact',
      hidden: false,
      title: { en: 'Contact us' },
      body: {},
      showPhone: true,
      showEmail: true,
      showAddress: true,
    },
    policies: {
      type: 'policies',
      hidden: false,
      title: { en: 'Store policies' },
      pages: ['shipping', 'returns', 'privacy'],
    },
  };
}

/** Walks a parsed document and lists every catalog, Page and image reference with its path. */
export function listReferences(doc) {
  const refs = [];
  const add = (kind, id, path) => {
    if (id !== null && id !== undefined) refs.push({ kind, id: String(id), path });
  };
  const image = (img, path) => {
    if (!img) return;
    add('media', img.mediaId, [...path, 'mediaId']);
    add('media', img.mobileMediaId, [...path, 'mobileMediaId']);
  };
  const target = (t, path) => {
    if (!t) return;
    if (t.type === 'collection') add('collection', t.collectionId, [...path, 'collectionId']);
    if (t.type === 'product') add('product', t.productId, [...path, 'productId']);
    if (t.type === 'listing') add('listing', t.listingId, [...path, 'listingId']);
  };
  add('media', doc.brand.logoMediaId, ['brand', 'logoMediaId']);
  add('media', doc.brand.faviconMediaId, ['brand', 'faviconMediaId']);
  target(doc.header.announcement.target, ['header', 'announcement', 'target']);
  doc.header.links.forEach((link, i) => {
    target(link.target, ['header', 'links', i, 'target']);
    link.children.forEach((child, j) =>
      target(child.target, ['header', 'links', i, 'children', j, 'target']),
    );
  });
  doc.footer.links.forEach((link, i) => target(link.target, ['footer', 'links', i, 'target']));
  doc.sections.forEach((s, i) => {
    const at = (...rest) => ['sections', i, ...rest];
    if (s.type === 'hero') {
      s.slides.forEach((slide, j) => {
        image(slide.image, at('slides', j, 'image'));
        target(slide.cta?.target, at('slides', j, 'cta', 'target'));
      });
    }
    if (s.type === 'categoryTiles') {
      s.tiles.forEach((tile, j) => {
        image(tile.image, at('tiles', j, 'image'));
        if (tile.source.type === 'collection')
          add('collection', tile.source.collectionId, at('tiles', j, 'source', 'collectionId'));
      });
    }
    if (s.type === 'productCollection') {
      const src = s.source;
      if (src.type === 'collection')
        add('collection', src.collectionId, at('source', 'collectionId'));
      if (src.type === 'page') add('page', src.pageLinkId, at('source', 'pageLinkId'));
      if (src.type === 'products')
        src.items.forEach((item, j) => add(item.kind, item.id, at('source', 'items', j, 'id')));
    }
    if (s.type === 'promo') {
      image(s.image, at('image'));
      target(s.cta?.target, at('cta', 'target'));
    }
    if (s.type === 'gallery') {
      s.images.forEach((entry, j) => {
        image(entry.image, at('images', j, 'image'));
        target(entry.target, at('images', j, 'target'));
      });
    }
  });
  return refs;
}

// ---------------------------------------------------------------------------------------------
// Request bodies and params

export const revisionParams = z.strictObject({ businessId: idSchema, revisionId: idSchema });

export const draftBody = z.strictObject({
  baseRevisionId: idSchema.nullable(),
  document: themeDocumentSchema,
});

export const baseBody = z.strictObject({ baseRevisionId: idSchema.nullable() });

export const publishBody = z.strictObject({ revisionId: idSchema });

export const previewBody = z.strictObject({
  document: themeDocumentSchema,
  // Preview the same theme with the product selection a Page's visitors get.
  ref: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .max(60)
    .nullable()
    .optional()
    .default(null),
});
