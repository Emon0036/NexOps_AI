import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { encryptPageToken } from '../../src/modules/messenger/messenger.crypto.js';
import { makePng } from '../fixtures/images.js';
import { TEST_ORIGIN } from '../helpers.js';
import { STRONG_PASSWORD, browser, buildDbApp } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

// Commerce 2.2 E01B gate: the store editor. One draft and one revision history for the whole
// shared store, separate edit (owner, manager) and publish (owner) rights, stale-save rejection
// for two simultaneous editors, draft vs public, rollback by restore, malicious documents,
// deleted products, another tenant's image, direct unauthorized calls and SKU grants that keep
// deciding what a published theme can show. Synthetic fixtures; Meta is a stubbed fetch.

const KEY = Buffer.alloc(32, 7).toString('base64');
const api = (path) => `/api/v1${path}`;
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let pool;
let app;
let mediaDir;
const users = {};
const biz = {};
const ids = {};
const sessions = {};
const store = (path = '') => api(`/businesses/${biz.noksha}/storefront${path}`);
const editor = (path = '') => store(`/editor${path}`);
const publicStore = (query = '') => request(app).get(api(`/storefronts/noksha-shop${query}`));

async function register(name) {
  const client = await browser(app);
  const res = await client.post(api('/auth/register'), {
    name,
    email: uniqueEmail(name),
    password: STRONG_PASSWORD,
  });
  expect(res.status).toBe(201);
  users[name] = { email: res.body.user.email, id: String(res.body.user.id) };
}

/** One signed-in session per person, reused: the login limiter allows only a few attempts. */
function signIn(name) {
  sessions[name] ??= (async () => {
    const client = await browser(app);
    const res = await client.post(api('/auth/login'), {
      email: users[name].email,
      password: STRONG_PASSWORD,
    });
    expect(res.status).toBe(200);
    return client;
  })();
  return sessions[name];
}

async function product(client, businessId, body) {
  const res = await client.post(api(`/businesses/${businessId}/products`), {
    cost: '100.00',
    ...body,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.product.id;
}

async function upload(client, businessId, rgb) {
  const res = await client.agent
    .post(api(`/businesses/${businessId}/media`))
    .set({ Origin: TEST_ORIGIN, 'X-CSRF-Token': client.csrf, 'Content-Type': 'image/png' })
    .send(makePng({ width: 320, height: 200, rgb }));
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.media;
}

const settings = (slug) => ({
  slug,
  displayName: 'Noksha',
  tagline: 'Everyday clothing',
  heroTitle: 'Noksha',
  heroBody: null,
  accentColor: '#b4471f',
  logoMediaId: null,
  heroMediaId: null,
  contactEmail: 'hello@example.com',
  contactPhone: null,
  contactAddress: null,
  shippingPolicy: 'Ships in two days.',
  returnsPolicy: null,
  privacyPolicy: null,
  freeDeliveryMin: null,
  deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: '1–2 days' }],
  aiChatEnabled: false,
});

/** The editor's current document, deep-copied for editing. */
async function currentDocument(client) {
  const res = await client.get(editor());
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return { state: res.body, document: structuredClone(res.body.document) };
}

const promoSection = (id, title, extra = {}) => ({
  id,
  type: 'promo',
  hidden: false,
  title: { en: title },
  body: {},
  cta: null,
  image: null,
  tone: 'soft',
  ...extra,
});

const productSection = (id, source, extra = {}) => ({
  id,
  type: 'productCollection',
  hidden: false,
  title: { en: 'Picked for you' },
  source,
  limit: 8,
  ...extra,
});

const sectionOf = (body, id) => body.store.theme.sections.find((s) => s.id === id);

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  mediaDir = mkdtempSync(join(tmpdir(), 'nexops-editor-'));
  ({ app } = buildDbApp(pool, {
    overrides: { TOKEN_ENCRYPTION_KEY: KEY, MEDIA_LOCAL_DIR: mediaDir },
  }));
  for (const name of ['owner', 'manager', 'agent', 'outsider']) await register(name);
  const owner = await signIn('owner');
  biz.noksha = (await owner.post(api('/businesses'), { name: 'Noksha' })).body.business.id;
  biz.elora = (await owner.post(api('/businesses'), { name: 'Elora' })).body.business.id;
  const outsider = await signIn('outsider');
  biz.outsider = (await outsider.post(api('/businesses'), { name: 'Outsider' })).body.business.id;
  for (const [name, role] of [
    ['manager', 'manager'],
    ['agent', 'agent'],
  ]) {
    await pool.execute(
      "INSERT INTO business_members (business_id, user_id, role, status) VALUES (?, ?, ?, 'active')",
      [biz.noksha, users[name].id, role],
    );
  }

  ids.shirt = await product(owner, biz.noksha, {
    name: 'Black Shirt',
    sku: 'NK-SH-1',
    category: 'Shirt',
    price: '1000.00',
    stockQty: 10,
  });
  ids.tee = await product(owner, biz.noksha, {
    name: 'Plain Tee',
    sku: 'NK-TS-1',
    category: 'T-shirt',
    price: '500.00',
    stockQty: 20,
  });
  ids.oud = await product(owner, biz.elora, {
    name: 'Midnight Oud',
    sku: 'EL-OUD-1',
    category: 'Perfume',
    price: '1500.00',
    stockQty: 5,
  });
  ids.outsiderProduct = await product(outsider, biz.outsider, {
    name: 'Outsider Bag',
    sku: 'OUT-1',
    price: '700.00',
    stockQty: 3,
  });

  expect((await owner.put(store(), settings('noksha-shop'))).status).toBe(200);
  for (const productId of [ids.shirt, ids.tee]) {
    const res = await owner.patch(store(`/products/${productId}`), {
      visible: true,
      brand: 'Noksha',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  }
  // Elora's perfume reaches the Noksha store through a published per-SKU grant.
  const granted = await owner.post(store('/listings'), {
    sourceBusinessId: biz.elora,
    productIds: [ids.oud],
  });
  expect(granted.status, JSON.stringify(granted.body)).toBe(200);
  const listings = await owner.get(store('/listings'));
  ids.listingOud = listings.body.items[0].id;
  expect(
    (await owner.patch(store(`/listings/${ids.listingOud}`), { published: true })).status,
  ).toBe(200);
  const collection = await owner.post(store('/collections'), { name: 'Clothing' });
  expect(collection.status, JSON.stringify(collection.body)).toBe(201);
  ids.clothing = collection.body.collection.id;
  expect(
    (await owner.patch(store(`/products/${ids.shirt}`), { collectionIds: [ids.clothing] })).status,
  ).toBe(200);
  expect((await owner.patch(store('/status'), { status: 'published' })).status).toBe(200);

  ids.banner = await upload(owner, biz.noksha, [180, 70, 30]);
  ids.draftOnlyImage = await upload(owner, biz.noksha, [40, 90, 60]);
  ids.outsiderImage = await upload(outsider, biz.outsider, [10, 10, 10]);
}, 120_000);

afterEach(() => {
  vi.unstubAllGlobals();
});

afterAll(async () => {
  await resetTestDatabase(pool);
  await pool.end();
  rmSync(mediaDir, { recursive: true, force: true });
});

describe('Commerce 2.2 E01B editor access', () => {
  it('starts from the NOVARA preset with the store’s own content and no published theme', async () => {
    const owner = await signIn('owner');
    const { state, document } = await currentDocument(owner);
    expect(state.draft).toBeNull();
    expect(state.published).toBeNull();
    expect(document).toEqual(state.defaults.document);
    expect(document.preset).toBe('novara');
    expect(state.options.plannedSections.map((p) => p.type)).toEqual([]);
    expect(state.catalog.collections).toEqual([
      expect.objectContaining({ id: ids.clothing, name: 'Clothing' }),
    ]);
    expect(state.catalog.brands).toEqual(['Noksha']);
    // The live store keeps its original look until a theme is published.
    const live = await publicStore();
    expect(live.status).toBe(200);
    expect(live.body.store.theme).toBeNull();
    expect(live.body.store.look).toBe('modern');
    expect(live.headers['cache-control']).toBe('public, no-cache');
  });

  it('refuses direct calls from agents, outsiders and anonymous visitors', async () => {
    const agent = await signIn('agent');
    const outsider = await signIn('outsider');
    const { document } = await currentDocument(await signIn('owner'));
    expect((await agent.get(editor())).status).toBe(403);
    expect((await agent.put(editor('/draft'), { baseRevisionId: null, document })).status).toBe(
      403,
    );
    expect((await agent.post(editor('/preview'), { document })).status).toBe(403);
    for (const res of [
      await outsider.get(editor()),
      await outsider.put(editor('/draft'), { baseRevisionId: null, document }),
      await outsider.post(editor('/publish'), { revisionId: '1' }),
    ]) {
      expect([403, 404]).toContain(res.status);
    }
    const anonymous = await request(app)
      .put(editor('/draft'))
      .set('Origin', TEST_ORIGIN)
      .send({ baseRevisionId: null, document });
    expect([401, 403]).toContain(anonymous.status);
    const [[{ count }]] = await pool.query('SELECT COUNT(*) AS count FROM storefront_revisions');
    expect(Number(count)).toBe(0);
  });
});

describe('Commerce 2.2 E01B drafts, publishing and history', () => {
  it('lets a manager save a draft but only the owner publish it', async () => {
    const manager = await signIn('manager');
    const { document } = await currentDocument(manager);
    document.sections.unshift(promoSection('promoone', 'Eid edit'));
    const saved = await manager.put(editor('/draft'), { baseRevisionId: null, document });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.draft).toMatchObject({ number: 1, kind: 'save' });
    ids.rev1 = saved.body.draft.id;

    const denied = await manager.post(editor('/publish'), { revisionId: ids.rev1 });
    expect(denied.status).toBe(403);
    expect((await publicStore()).body.store.theme).toBeNull();
  });

  it('rejects the stale save of a second editor instead of overwriting the first', async () => {
    const owner = await signIn('owner');
    const manager = await signIn('manager');
    // Both opened draft 1.
    const a = (await currentDocument(owner)).document;
    const b = (await currentDocument(manager)).document;
    a.sections[0].title = { en: 'Owner title' };
    b.sections[0].title = { en: 'Manager title' };
    const first = await owner.put(editor('/draft'), { baseRevisionId: ids.rev1, document: a });
    expect(first.status).toBe(200);
    ids.rev2 = first.body.draft.id;
    const second = await manager.put(editor('/draft'), { baseRevisionId: ids.rev1, document: b });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('STALE_DRAFT');
    expect(second.body.error.details.current).toMatchObject({ number: 2, createdBy: 'owner' });
    // A brand-new draft cannot be forced over an existing one either.
    const forced = await manager.put(editor('/draft'), { baseRevisionId: null, document: b });
    expect(forced.status).toBe(409);
    expect((await currentDocument(owner)).document.sections[0].title).toEqual({
      en: 'Owner title',
    });
  });

  it('keeps the public store on the published revision while the draft moves on', async () => {
    const owner = await signIn('owner');
    const published = await owner.post(editor('/publish'), { revisionId: ids.rev2 });
    expect(published.status, JSON.stringify(published.body)).toBe(200);
    expect(published.body.published).toMatchObject({ number: 2 });

    const live = await publicStore();
    expect(live.body.store.theme.revision).toBe(2);
    expect(live.body.store.look).toBe('themed');
    expect(sectionOf(live.body, 'promoone').title).toEqual({ en: 'Owner title' });

    const { document } = await currentDocument(owner);
    document.sections[0].title = { en: 'Draft only title' };
    const saved = await owner.put(editor('/draft'), { baseRevisionId: ids.rev2, document });
    ids.rev3 = saved.body.draft.id;
    expect(sectionOf((await publicStore()).body, 'promoone').title).toEqual({
      en: 'Owner title',
    });
    // The authenticated preview renders the draft through the same public shape.
    const preview = await owner.post(editor('/preview'), { document });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.headers['cache-control']).toBe('no-store');
    expect(preview.body.store.preview).toBe(true);
    expect(sectionOf(preview.body, 'promoone').title).toEqual({ en: 'Draft only title' });

    // Publishing an older revision than the current draft is refused as stale.
    const stale = await owner.post(editor('/publish'), { revisionId: ids.rev2 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('STALE_DRAFT');
  });

  it('rolls back by restoring an older version as a new revision, then publishing it', async () => {
    const owner = await signIn('owner');
    expect((await owner.post(editor('/publish'), { revisionId: ids.rev3 })).status).toBe(200);
    expect(sectionOf((await publicStore()).body, 'promoone').title).toEqual({
      en: 'Draft only title',
    });

    const restored = await owner.post(editor(`/revisions/${ids.rev2}/restore`), {
      baseRevisionId: ids.rev3,
    });
    expect(restored.status, JSON.stringify(restored.body)).toBe(200);
    expect(restored.body.draft).toMatchObject({ number: 4, kind: 'restore', sourceNumber: 2 });
    expect(restored.body.document.sections[0].title).toEqual({ en: 'Owner title' });
    // Restoring changed the draft only; the public store still shows revision 3.
    expect((await publicStore()).body.store.theme.revision).toBe(3);
    expect(
      (await owner.post(editor('/publish'), { revisionId: restored.body.draft.id })).status,
    ).toBe(200);
    const live = await publicStore();
    expect(live.body.store.theme.revision).toBe(4);
    expect(sectionOf(live.body, 'promoone').title).toEqual({ en: 'Owner title' });
    ids.rev4 = restored.body.draft.id;

    const history = await owner.get(editor('/revisions'));
    expect(history.body.revisions.map((r) => [r.number, r.kind])).toEqual([
      [4, 'restore'],
      [3, 'save'],
      [2, 'save'],
      [1, 'save'],
    ]);
    expect(history.body.revisions[0]).toMatchObject({ isDraft: true, isPublished: true });
    // Revisions are never rewritten: revision 3 still holds its own title.
    const [[row]] = await pool.execute('SELECT document FROM storefront_revisions WHERE id = ?', [
      ids.rev3,
    ]);
    const doc = typeof row.document === 'string' ? JSON.parse(row.document) : row.document;
    expect(doc.sections[0].title).toEqual({ en: 'Draft only title' });

    const actions = (
      await pool.execute(
        "SELECT action FROM audit_logs WHERE business_id = ? AND action LIKE 'storefront.theme_%' ORDER BY id",
        [biz.noksha],
      )
    )[0].map((r) => r.action);
    expect(actions).toEqual([
      'storefront.theme_saved',
      'storefront.theme_saved',
      'storefront.theme_published',
      'storefront.theme_saved',
      'storefront.theme_published',
      'storefront.theme_restored',
      'storefront.theme_published',
    ]);
  });

  it('resets to the NOVARA preset as a new draft after the owner confirms', async () => {
    const manager = await signIn('manager');
    const reset = await manager.post(editor('/reset'), { baseRevisionId: ids.rev4 });
    expect(reset.status).toBe(200);
    expect(reset.body.draft).toMatchObject({ number: 5, kind: 'reset' });
    const { state } = await currentDocument(manager);
    expect(reset.body.document).toEqual(state.defaults.document);
    ids.rev5 = reset.body.draft.id;
    // Still published: revision 4.
    expect((await publicStore()).body.store.theme.revision).toBe(4);
  });
});

describe('Commerce 2.2 E01B validation', () => {
  async function attempt(mutate) {
    const owner = await signIn('owner');
    const { state, document } = await currentDocument(owner);
    mutate(document);
    return owner.put(editor('/draft'), { baseRevisionId: state.draft.id, document });
  }
  const paths = (res) => (res.body.error.details?.issues ?? []).map((i) => i.path);

  it('refuses scripts, HTML, CSS, unsafe links, unknown blocks and fields', async () => {
    const cases = [
      [
        (d) => d.sections.unshift(promoSection('xsscase', '<script>alert(1)</script>')),
        'document.sections.0.title.en',
      ],
      [
        (d) => d.sections.unshift(promoSection('imgcase', 'Hi <img src=x onerror=alert(1)>')),
        'document.sections.0.title.en',
      ],
      [
        (d) =>
          d.header.links.push({
            id: 'linkjs1',
            label: { en: 'Go' },
            target: { type: 'url', href: 'javascript:alert(1)' },
          }),
        'document.header.links.0.target.href',
      ],
      [
        (d) =>
          d.header.links.push({
            id: 'linkhttp',
            label: { en: 'Go' },
            target: { type: 'url', href: 'http://example.com' },
          }),
        'document.header.links.0.target.href',
      ],
      [
        (d) => d.sections.push({ id: 'htmlblock', type: 'html', html: '<b>x</b>' }),
        'document.sections.4.type',
      ],
      [(d) => (d.sections[0].css = 'body{display:none}'), 'document.sections.0'],
      [(d) => (d.theme.light.accent = 'red;background:url(x)'), 'document.theme.light.accent'],
      [(d) => (d.theme.headingFont = 'Comic Sans'), 'document.theme.headingFont'],
      [(d) => (d.theme.customCss = '*{}'), 'document.theme'],
      [
        (d) => d.sections.push({ id: 'salesale', type: 'sale', endsAt: '2027-01-01' }),
        'document.sections.4',
      ],
      [
        (d) => (d.sections[2].source = { type: 'sql', query: 'DROP TABLE products' }),
        'document.sections.2.source.type',
      ],
    ];
    for (const [mutate, path] of cases) {
      const res = await attempt(mutate);
      expect(res.status, path).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
      expect(
        paths(res).some((p) => p.startsWith(path)),
        `${path} in ${paths(res)}`,
      ).toBe(true);
    }
  });

  it('enforces counts, nesting depth, unique IDs, size and colour contrast', async () => {
    const deep = await attempt((d) =>
      d.header.links.push({
        id: 'toplevel',
        label: { en: 'Shop' },
        target: { type: 'catalog' },
        children: [
          {
            id: 'secondlvl',
            label: { en: 'Shirts' },
            target: { type: 'catalog' },
            children: [{ id: 'thirdlvl', label: { en: 'Too deep' }, target: { type: 'catalog' } }],
          },
        ],
      }),
    );
    expect(deep.status).toBe(400);
    expect(paths(deep)).toContain('document.header.links.0.children.0');

    const tooMany = await attempt((d) => {
      for (let i = 0; i < 27; i += 1)
        d.sections.push(promoSection(`promo${String(i).padStart(3, '0')}`, 'More'));
    });
    expect(tooMany.status).toBe(400);
    expect(paths(tooMany)).toContain('document.sections');

    const duplicate = await attempt((d) => {
      d.sections.push(promoSection('sameid01', 'One'), promoSection('sameid01', 'Two'));
    });
    expect(duplicate.status).toBe(400);
    expect(paths(duplicate)).toContain('document.sections.5.id');

    const tooLong = await attempt((d) =>
      d.sections.push(promoSection('longtext', 'x'.repeat(121))),
    );
    expect(tooLong.status).toBe(400);

    const lowContrast = await attempt((d) => {
      d.theme.light.paper = '#3a3a3a';
      d.theme.light.accent = '#4a4a4a';
    });
    expect(lowContrast.status).toBe(400);
    expect(paths(lowContrast)).toEqual(
      expect.arrayContaining(['document.theme.light.paper', 'document.theme.light.accent']),
    );
    // Dark mode is checked too once visitors can see it.
    const darkLow = await attempt((d) => {
      d.theme.mode = 'system';
      d.theme.dark.paper = '#e0e0e0';
    });
    expect(darkLow.status).toBe(400);
    expect(paths(darkLow)).toContain('document.theme.dark.paper');

    const big = await attempt((d) => {
      const long = 'ক'.repeat(300);
      for (let i = 0; i < 12; i += 1) {
        d.sections.push({
          id: `bighero${String(i).padStart(2, '0')}`,
          type: 'hero',
          hidden: false,
          slides: Array.from({ length: 5 }, (_, j) => ({
            id: `bigslide${i}x${j}`,
            title: { bn: 'ক'.repeat(120) },
            body: { bn: long },
            cta: null,
            image: null,
          })),
        });
      }
    });
    expect(big.status).toBe(422);
    expect(big.body.error.code).toBe('DOCUMENT_TOO_LARGE');
    const [[{ count }]] = await pool.query('SELECT COUNT(*) AS count FROM storefront_revisions');
    expect(Number(count)).toBe(5);
  });

  it('refuses another tenant’s image, forged catalog IDs and unlinked Pages', async () => {
    const theirImage = await attempt((d) =>
      d.sections.unshift(
        promoSection('theirimg', 'Banner', { image: { mediaId: ids.outsiderImage.id, alt: {} } }),
      ),
    );
    expect(theirImage.status).toBe(422);
    expect(theirImage.body.error.code).toBe('INVALID_REFERENCE');
    expect(paths(theirImage)).toEqual(['document.sections.0.image.mediaId']);

    const forged = await attempt((d) => {
      d.sections.push(
        productSection('forgedp1', {
          type: 'products',
          items: [
            { kind: 'product', id: ids.outsiderProduct },
            { kind: 'product', id: ids.oud }, // Elora's SKU is only reachable through its grant
            { kind: 'listing', id: '999999' },
          ],
        }),
        productSection('forgedc1', { type: 'collection', collectionId: '999999' }),
        productSection('forgedpg', { type: 'page', pageLinkId: '999999' }),
      );
    });
    expect(forged.status).toBe(422);
    expect(paths(forged)).toEqual([
      'document.sections.4.source.items.0.id',
      'document.sections.4.source.items.1.id',
      'document.sections.4.source.items.2.id',
      'document.sections.5.source.collectionId',
      'document.sections.6.source.pageLinkId',
    ]);

    // The preview checks the same references.
    const owner = await signIn('owner');
    const { document } = await currentDocument(owner);
    document.brand.logoMediaId = ids.outsiderImage.id;
    expect((await owner.post(editor('/preview'), { document })).status).toBe(422);
  });
});

describe('Commerce 2.2 E01B shared-store rendering', () => {
  it('serves theme images only once published; draft images stay private', async () => {
    const owner = await signIn('owner');
    const { state, document } = await currentDocument(owner);
    document.sections.unshift(
      promoSection('bannerpr', 'Winter', {
        image: { mediaId: ids.banner.id, alt: { en: 'Winter coats' }, focus: 'top' },
      }),
    );
    const saved = await owner.put(editor('/draft'), { baseRevisionId: state.draft.id, document });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const preview = await owner.post(editor('/preview'), { document });
    const draftUrl = sectionOf(preview.body, 'bannerpr').image.url;
    expect(draftUrl).toBe(`/api/v1/businesses/${biz.noksha}/media/${ids.banner.id}/content`);
    const key = ids.banner.url.split('/').at(-2);
    expect(key).toBe(ids.banner.id);

    const [[media]] = await pool.execute('SELECT storage_key FROM media_assets WHERE id = ?', [
      ids.banner.id,
    ]);
    expect((await request(app).get(api(`/media/${media.storage_key}`))).status).toBe(404);
    expect((await owner.post(editor('/publish'), { revisionId: saved.body.draft.id })).status).toBe(
      200,
    );
    const live = await publicStore();
    const banner = sectionOf(live.body, 'bannerpr');
    expect(banner.image).toMatchObject({
      url: `/api/v1/media/${media.storage_key}`,
      alt: { en: 'Winter coats' },
      focus: 'top',
    });
    expect((await request(app).get(banner.image.url)).status).toBe(200);
    const [[other]] = await pool.execute('SELECT storage_key FROM media_assets WHERE id = ?', [
      ids.draftOnlyImage.id,
    ]);
    expect((await request(app).get(api(`/media/${other.storage_key}`))).status).toBe(404);
  });

  it('sources collection blocks from selected products, a collection, a brand and a Page', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => json({ id: new URL(url).pathname.split('/').pop(), name: 'Page' })),
    );
    const owner = await signIn('owner');
    const encrypted = encryptPageToken('synthetic-page-token', KEY);
    const [channel] = await pool.execute(
      `INSERT INTO channels
         (business_id,platform,external_account_id,display_name,token_ciphertext,token_nonce,token_auth_tag)
       VALUES (?,'facebook_messenger','880001','Noksha',?,?,?) RETURNING id`,
      [biz.noksha, encrypted.ciphertext, encrypted.nonce, encrypted.authTag],
    );
    const link = await owner.post(store('/pages'), { channelId: String(channel.insertId) });
    expect(link.status, JSON.stringify(link.body)).toBe(200);
    ids.link = link.body.link.id;
    ids.ref = link.body.link.ref;
    expect(
      (await owner.patch(store(`/products/${ids.tee}`), { pageLinkIds: [ids.link] })).status,
    ).toBe(200);

    const { state, document } = await currentDocument(owner);
    expect(state.catalog.pages).toEqual([
      expect.objectContaining({ id: ids.link, ref: ids.ref, effective: true }),
    ]);
    document.sections.push(
      productSection('picked01', {
        type: 'products',
        items: [
          { kind: 'listing', id: ids.listingOud },
          { kind: 'product', id: ids.tee },
          { kind: 'product', id: ids.shirt },
        ],
      }),
      productSection('bycoll01', { type: 'collection', collectionId: ids.clothing }),
      productSection('bybrand1', { type: 'brand', brand: 'Noksha' }),
      productSection('bypage01', { type: 'page', pageLinkId: ids.link }),
    );
    const saved = await owner.put(editor('/draft'), { baseRevisionId: state.draft.id, document });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect((await owner.post(editor('/publish'), { revisionId: saved.body.draft.id })).status).toBe(
      200,
    );
    ids.published = saved.body.draft.id;

    const live = (await publicStore()).body;
    const names = (id) => sectionOf(live, id).items.map((i) => i.name);
    expect(names('picked01')).toEqual(['Midnight Oud', 'Plain Tee', 'Black Shirt']);
    expect(names('bycoll01')).toEqual(['Black Shirt']);
    expect(names('bybrand1').sort()).toEqual(['Black Shirt', 'Plain Tee']);
    expect(names('bypage01')).toEqual(['Plain Tee']);
    // Prices come from the catalog; no ID, cost or price is stored in the theme.
    const picked = sectionOf(live, 'picked01').items;
    expect(picked[0]).toMatchObject({ price: '1500.00' });
    expect(picked[1]).toMatchObject({ price: '500.00' });
    expect(JSON.stringify(live.store.theme)).not.toMatch(/"(id|productId|listingId|cost)":"\d/);
    const [[row]] = await pool.execute('SELECT document FROM storefront_revisions WHERE id = ?', [
      ids.published,
    ]);
    expect(JSON.stringify(row.document)).not.toContain('1500');

    // The same theme with another product selection: a visitor from the Page sees its items.
    const newest = (body) => sectionOf(body, 'newestdefault').items.map((i) => i.name);
    expect(newest(live).sort()).toEqual(['Black Shirt', 'Midnight Oud', 'Plain Tee']);
    expect(newest((await publicStore(`?ref=${ids.ref}`)).body)).toEqual(['Plain Tee']);
    const previewAsPage = await owner.post(editor('/preview'), { document, ref: ids.ref });
    expect(newest(previewAsPage.body)).toEqual(['Plain Tee']);
    // Unknown referral keys and ad parameters are ignored, not refused.
    const odd = await publicStore('?ref=NOT%20A%20REF&fbclid=abc');
    expect(odd.status).toBe(200);
    expect(newest(odd.body)).toHaveLength(3);
  });

  it('drops deleted products at render time and refuses them in new drafts', async () => {
    const owner = await signIn('owner');
    await pool.execute("UPDATE products SET status = 'archived' WHERE id = ?", [ids.shirt]);
    const live = (await publicStore()).body;
    expect(sectionOf(live, 'picked01').items.map((i) => i.name)).toEqual([
      'Midnight Oud',
      'Plain Tee',
    ]);
    expect(sectionOf(live, 'bycoll01').items).toEqual([]);

    const { state, document } = await currentDocument(owner);
    document.sections[0].title = { en: 'Edited' };
    const res = await owner.put(editor('/draft'), { baseRevisionId: state.draft.id, document });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual([
      expect.objectContaining({
        path: expect.stringMatching(/source\.items\.2\.id$/),
        message: 'This product is archived.',
      }),
    ]);
    await pool.execute("UPDATE products SET status = 'active' WHERE id = ?", [ids.shirt]);
  });

  it('never overrides SKU grants: a revoked grant disappears from the published theme', async () => {
    const owner = await signIn('owner');
    const revoked = await owner.delete(store(`/listings/${ids.listingOud}`));
    expect([200, 204]).toContain(revoked.status);
    const live = (await publicStore()).body;
    expect(sectionOf(live, 'picked01').items.map((i) => i.name)).toEqual([
      'Plain Tee',
      'Black Shirt',
    ]);

    // Publishing again neither restores the grant nor changes any listing.
    const before = (
      await pool.execute('SELECT id, status, published FROM store_listings ORDER BY id')
    )[0];
    const { state } = await currentDocument(owner);
    const publish = await owner.post(editor('/publish'), { revisionId: state.draft.id });
    expect(publish.status).toBe(200);
    const after = (
      await pool.execute('SELECT id, status, published FROM store_listings ORDER BY id')
    )[0];
    expect(after).toEqual(before);
    expect(
      sectionOf((await publicStore()).body, 'picked01').items.map((i) => i.name),
    ).not.toContain('Midnight Oud');

    // And a published revision that names the revoked grant can no longer be republished
    // after a newer draft: the draft must drop it first.
    const { document } = await currentDocument(owner);
    const res = await owner.put(editor('/draft'), { baseRevisionId: state.draft.id, document });
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues[0].message).toBe(
      'This shared item was removed from the store.',
    );
  });
});
