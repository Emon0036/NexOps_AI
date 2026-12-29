import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makePng, SVG } from '../fixtures/images.js';
import { TEST_ORIGIN } from '../helpers.js';
import { STRONG_PASSWORD, browser, buildDbApp } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

// Commerce E01 gate: two independently branded stores (Elora published, Noksha draft), draft
// products and unpublished stores hidden from the public API, tenant isolation, image upload
// validation and slug conflicts. Synthetic fixtures only.

let pool;
let app;
let mediaDir;
const users = {};
const biz = {};
const ids = {};
const api = (path) => `/api/v1${path}`;

function rebuild(overrides = {}) {
  ({ app } = buildDbApp(pool, { overrides: { MEDIA_LOCAL_DIR: mediaDir, ...overrides } }));
}

async function register(name) {
  const client = await browser(app);
  const res = await client.post(api('/auth/register'), {
    name,
    email: uniqueEmail(name),
    password: STRONG_PASSWORD,
  });
  expect(res.status).toBe(201);
  const [[row]] = await pool.execute('SELECT id FROM users WHERE email = ?', [res.body.user.email]);
  users[name] = { email: res.body.user.email, id: String(row.id) };
}

async function signIn(name) {
  const client = await browser(app);
  const res = await client.post(api('/auth/login'), {
    email: users[name].email,
    password: STRONG_PASSWORD,
  });
  expect(res.status).toBe(200);
  return client;
}

async function addMember(businessId, name, role) {
  await pool.execute(
    "INSERT INTO business_members (business_id, user_id, role, status) VALUES (?, ?, ?, 'active')",
    [businessId, users[name].id, role],
  );
}

function upload(client, businessId, body, type = 'image/png') {
  return client.agent
    .post(api(`/businesses/${businessId}/media`))
    .set({ Origin: TEST_ORIGIN, 'X-CSRF-Token': client.csrf, 'Content-Type': type })
    .send(body);
}

async function product(client, businessId, body) {
  const res = await client.post(api(`/businesses/${businessId}/products`), body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.product.id;
}

const settings = (overrides = {}) => ({
  slug: 'elora',
  displayName: 'Elora',
  tagline: 'Fragrance, made slowly',
  heroTitle: 'Warm amber, quiet woods',
  heroBody: 'Eau de parfum in small batches.',
  accentColor: '#603547',
  logoMediaId: null,
  heroMediaId: null,
  contactEmail: 'hello@elora.example',
  contactPhone: '+880 1700 000000',
  contactAddress: 'Dhaka',
  shippingPolicy: 'Ships in 2–3 days.',
  returnsPolicy: 'Unopened bottles within 7 days.',
  privacyPolicy: null,
  freeDeliveryMin: '5000',
  deliveryOptions: [
    { label: 'Inside Dhaka', fee: '60', eta: '1–2 days' },
    { label: 'Outside Dhaka', fee: '120', eta: '3–5 days' },
  ],
  aiChatEnabled: false,
  ...overrides,
});

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  mediaDir = mkdtempSync(join(tmpdir(), 'nexops-media-'));
  rebuild();
  for (const name of ['eloraOwner', 'nokshaOwner', 'eloraManager', 'eloraAgent']) {
    await register(name);
  }
  const elora = await signIn('eloraOwner');
  biz.elora = (await elora.post(api('/businesses'), { name: 'Elora Fragrance' })).body.business.id;
  const noksha = await signIn('nokshaOwner');
  biz.noksha = (await noksha.post(api('/businesses'), { name: 'Noksha' })).body.business.id;
  await addMember(biz.elora, 'eloraManager', 'manager');
  await addMember(biz.elora, 'eloraAgent', 'agent');
}, 60_000);

afterAll(async () => {
  await resetTestDatabase(pool);
  await pool.end();
  rmSync(mediaDir, { recursive: true, force: true });
});

describe('Commerce E01 storefront', () => {
  it('keeps existing products hidden and the legacy product API unchanged', async () => {
    const owner = await signIn('eloraOwner');
    ids.amber = await product(owner, biz.elora, {
      name: 'Amber Noir 50 ml',
      sku: 'ELR-AMB-50',
      category: 'Eau de parfum',
      price: '4200.00',
      cost: '1500.00',
      stockQty: 12,
    });
    const legacy = await owner.get(api(`/businesses/${biz.elora}/products/${ids.amber}`));
    expect(legacy.status).toBe(200);
    expect(Object.keys(legacy.body.product)).not.toContain('visible');

    const list = await owner.get(api(`/businesses/${biz.elora}/storefront/products`));
    expect(list.status).toBe(200);
    expect(list.body.items[0]).toMatchObject({ id: ids.amber, visible: false, slug: null });

    const empty = await owner.get(api(`/businesses/${biz.elora}/storefront`));
    expect(empty.body.storefront).toBeNull();
    expect(empty.body.suggestion.slug).toBe('elora-fragrance');
  });

  it('validates uploads by content, type and size', async () => {
    const owner = await signIn('eloraOwner');
    const text = await upload(owner, biz.elora, Buffer.from('hello'), 'text/plain');
    expect(text.status).toBe(415);
    expect((await upload(owner, biz.elora, SVG, 'image/svg+xml')).status).toBe(415);
    const disguised = await upload(owner, biz.elora, SVG, 'image/png');
    expect(disguised.status).toBe(422);
    expect(disguised.body.error.code).toBe('INVALID_IMAGE');
    expect((await upload(owner, biz.elora, makePng(), 'image/jpeg')).body.error.code).toBe(
      'INVALID_IMAGE',
    );
    expect((await upload(owner, biz.elora, makePng().subarray(0, 30))).status).toBe(422);
    expect((await upload(owner, biz.elora, Buffer.alloc(0))).body.error.code).toBe('EMPTY_UPLOAD');

    rebuild({ MEDIA_MAX_UPLOAD_BYTES: '100000' });
    const small = await signIn('eloraOwner');
    const big = makePng({
      width: 2,
      height: 2,
      extraChunks: [['pHYs', Buffer.alloc(120_000)]],
    });
    const tooBig = await upload(small, biz.elora, big);
    expect(tooBig.status).toBe(413);
    rebuild();

    const anonymous = await browser(app);
    expect((await upload(anonymous, biz.elora, makePng())).status).toBe(401);
    expect(readdirSync(mediaDir).filter((f) => !f.startsWith('.'))).toHaveLength(0);
  });

  it('stores images without metadata and serves them only to members', async () => {
    const owner = await signIn('eloraOwner');
    const png = makePng({
      width: 8,
      height: 6,
      extraChunks: [['tEXt', Buffer.from('Comment\0GPS-SECRET')]],
    });
    const res = await upload(owner, biz.elora, png);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.media).toMatchObject({ mimeType: 'image/png', width: 8, height: 6 });
    ids.logo = res.body.media.id;
    ids.bottle = (await upload(owner, biz.elora, makePng({ rgb: [96, 53, 71] }))).body.media.id;
    ids.hiddenImage = (await upload(owner, biz.elora, makePng({ rgb: [1, 2, 3] }))).body.media.id;

    const file = await owner.agent.get(res.body.media.url);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(file.body).includes(Buffer.from('GPS-SECRET'))).toBe(false);

    const noksha = await signIn('nokshaOwner');
    expect((await noksha.get(res.body.media.url)).status).toBe(404);
    expect(
      (await noksha.get(api(`/businesses/${biz.noksha}/media/${ids.logo}/content`))).status,
    ).toBe(404);
  });

  it('normalizes store slugs and rejects reserved or conflicting ones', async () => {
    const owner = await signIn('eloraOwner');
    const reserved = await owner.put(
      api(`/businesses/${biz.elora}/storefront`),
      settings({ slug: 'Admin' }),
    );
    expect(reserved.status).toBe(400);

    const saved = await owner.put(
      api(`/businesses/${biz.elora}/storefront`),
      settings({ slug: '  Elora!! ', logoMediaId: ids.logo, heroMediaId: ids.bottle }),
    );
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.storefront).toMatchObject({
      slug: 'elora',
      status: 'draft',
      accentColor: '#603547',
      accentText: '#ffffff',
    });
    expect(saved.body.storefront.deliveryOptions).toHaveLength(2);

    const noksha = await signIn('nokshaOwner');
    const taken = await noksha.put(
      api(`/businesses/${biz.noksha}/storefront`),
      settings({ slug: 'ELORA', displayName: 'Noksha', accentColor: '#214D40' }),
    );
    expect(taken.status).toBe(409);
    expect(taken.body.error.code).toBe('SLUG_TAKEN');

    // Another tenant's image cannot be attached by ID.
    const foreignLogo = await noksha.put(
      api(`/businesses/${biz.noksha}/storefront`),
      settings({ slug: 'noksha', logoMediaId: ids.logo }),
    );
    expect(foreignLogo.status).toBe(422);
    expect(foreignLogo.body.error.code).toBe('MEDIA_NOT_FOUND');

    const nokshaSaved = await noksha.put(
      api(`/businesses/${biz.noksha}/storefront`),
      settings({
        slug: 'noksha',
        displayName: 'Noksha',
        accentColor: '#214D40',
        deliveryOptions: [{ label: 'Nationwide', fee: '100' }],
      }),
    );
    expect(nokshaSaved.status).toBe(200);
    expect(nokshaSaved.body.storefront.accentColor).toBe('#214d40');
  });

  it('enforces roles: owners manage the store, managers publish products, agents cannot', async () => {
    const manager = await signIn('eloraManager');
    expect((await manager.get(api(`/businesses/${biz.elora}/storefront`))).status).toBe(200);
    expect((await manager.put(api(`/businesses/${biz.elora}/storefront`), settings())).status).toBe(
      403,
    );
    expect(
      (
        await manager.patch(api(`/businesses/${biz.elora}/storefront/status`), {
          status: 'published',
        })
      ).status,
    ).toBe(403);

    const agent = await signIn('eloraAgent');
    expect((await agent.get(api(`/businesses/${biz.elora}/storefront`))).status).toBe(403);
    expect(
      (
        await agent.patch(api(`/businesses/${biz.elora}/storefront/products/${ids.amber}`), {
          visible: true,
        })
      ).status,
    ).toBe(403);
    expect((await upload(agent, biz.elora, makePng())).status).toBe(403);

    const published = await manager.patch(
      api(`/businesses/${biz.elora}/storefront/products/${ids.amber}`),
      { visible: true, images: [{ mediaId: ids.bottle, alt: 'Amber Noir bottle' }] },
    );
    expect(published.status, JSON.stringify(published.body)).toBe(200);
    expect(published.body.product).toMatchObject({ visible: true, slug: 'amber-noir-50-ml' });
    expect(published.body.product.images).toHaveLength(1);
  });

  it('publishes products with unique slugs and refuses inactive or foreign products', async () => {
    const owner = await signIn('eloraOwner');
    ids.hidden = await product(owner, biz.elora, {
      name: 'Secret Draft',
      sku: 'ELR-DRAFT',
      price: '9999',
      stockQty: 3,
    });
    await owner.patch(api(`/businesses/${biz.elora}/storefront/products/${ids.hidden}`), {
      images: [{ mediaId: ids.hiddenImage, alt: null }],
    });
    ids.inactive = await product(owner, biz.elora, {
      name: 'Amber Noir 50 ml',
      sku: 'ELR-AMB-50-B',
      price: '4200',
      status: 'draft',
    });
    const inactive = await owner.patch(
      api(`/businesses/${biz.elora}/storefront/products/${ids.inactive}`),
      { visible: true },
    );
    expect(inactive.status).toBe(409);
    expect(inactive.body.error.code).toBe('PRODUCT_NOT_ACTIVE');

    ids.soldOut = await product(owner, biz.elora, {
      name: 'Amber Noir 50 ml',
      sku: 'ELR-AMB-50-C',
      category: 'Eau de parfum',
      price: '3900',
      stockQty: 0,
    });
    const second = await owner.patch(
      api(`/businesses/${biz.elora}/storefront/products/${ids.soldOut}`),
      { visible: true },
    );
    expect(second.body.product.slug).toBe('amber-noir-50-ml-2');
    const clash = await owner.patch(
      api(`/businesses/${biz.elora}/storefront/products/${ids.soldOut}`),
      { slug: 'Amber Noir 50 ml' },
    );
    expect(clash.status).toBe(409);
    expect(clash.body.error.code).toBe('SLUG_TAKEN');

    const foreignImage = await owner.patch(
      api(`/businesses/${biz.elora}/storefront/products/${ids.soldOut}`),
      { images: [{ mediaId: '999999', alt: null }] },
    );
    expect(foreignImage.status).toBe(422);

    const noksha = await signIn('nokshaOwner');
    expect(
      (
        await noksha.patch(api(`/businesses/${biz.noksha}/storefront/products/${ids.amber}`), {
          visible: false,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await noksha.patch(api(`/businesses/${biz.elora}/storefront/products/${ids.amber}`), {
          visible: false,
        })
      ).status,
    ).toBe(404);
  });

  it('hides unpublished stores and requires a delivery option to publish', async () => {
    const pub = request(app);
    expect((await pub.get(api('/storefronts/elora'))).status).toBe(404);
    expect((await pub.get(api('/storefronts/elora/products'))).status).toBe(404);

    const owner = await signIn('eloraOwner');
    await owner.put(
      api(`/businesses/${biz.elora}/storefront`),
      settings({ logoMediaId: ids.logo, heroMediaId: ids.bottle, deliveryOptions: [] }),
    );
    const blocked = await owner.patch(api(`/businesses/${biz.elora}/storefront/status`), {
      status: 'published',
    });
    expect(blocked.body.error.code).toBe('DELIVERY_REQUIRED');

    await owner.put(
      api(`/businesses/${biz.elora}/storefront`),
      settings({ logoMediaId: ids.logo, heroMediaId: ids.bottle }),
    );
    const live = await owner.patch(api(`/businesses/${biz.elora}/storefront/status`), {
      status: 'published',
    });
    expect(live.status).toBe(200);
    expect(live.body.storefront.status).toBe('published');
    expect(live.body.catalog).toEqual({ active: 3, visible: 2 });
  });

  it('serves strict public DTOs for the published store only (Noksha stays draft)', async () => {
    const pub = request(app);
    const store = await pub.get(api('/storefronts/elora'));
    expect(store.status).toBe(200);
    expect(store.headers['set-cookie']).toBeUndefined();
    expect(store.body.store).toMatchObject({
      slug: 'elora',
      name: 'Elora',
      accentColor: '#603547',
      currency: 'BDT',
      categories: ['Eau de parfum'],
      aiChatEnabled: false,
    });
    expect(store.body.store.delivery.options.map((o) => o.fee)).toEqual(['60.00', '120.00']);
    expect(store.body.store.logo.url).toMatch(/^\/api\/v1\/media\/[A-Za-z0-9_-]{32}\.png$/);

    const catalog = await pub.get(api('/storefronts/elora/products?sort=price_asc'));
    expect(catalog.status).toBe(200);
    expect(catalog.body.items.map((p) => p.slug)).toEqual([
      'amber-noir-50-ml-2',
      'amber-noir-50-ml',
    ]);
    expect(catalog.body.items.map((p) => p.inStock)).toEqual([false, true]);
    const json = JSON.stringify(catalog.body) + JSON.stringify(store.body);
    for (const secret of ['cost', '1500', 'stockQty', 'stock_qty', 'Secret Draft', 'business_id']) {
      expect(json).not.toContain(secret);
    }

    const detail = await pub.get(api('/storefronts/elora/products/amber-noir-50-ml'));
    expect(detail.status).toBe(200);
    expect(Object.keys(detail.body.product).sort()).toEqual(
      [
        'brand',
        'category',
        'currency',
        'description',
        'family',
        'options',
        'images',
        'inStock',
        'name',
        'price',
        'sku',
        'slug',
      ].sort(),
    );
    expect(detail.body.product.images[0]).toMatchObject({ alt: 'Amber Noir bottle', width: 4 });

    // Draft and inactive products are invisible by slug and by numeric ID.
    for (const path of [
      `/storefronts/elora/products/secret-draft`,
      `/storefronts/elora/products/${ids.hidden}`,
      `/storefronts/elora/products/${ids.inactive}`,
    ]) {
      expect((await pub.get(api(path))).status).toBe(404);
    }
    expect((await pub.get(api('/storefronts/elora/products?search=Secret'))).body.total).toBe(0);
    expect((await pub.get(api('/storefronts/elora/products?search=%25'))).body.total).toBe(0);
    expect((await pub.get(api('/storefronts/elora/products?pageSize=500'))).status).toBe(400);

    expect((await pub.get(api('/storefronts/noksha'))).status).toBe(404);
    expect((await pub.get(api('/storefronts/noksha/products'))).status).toBe(404);
  });

  it('serves public images only while a published store shows them', async () => {
    const pub = request(app);
    const store = (await pub.get(api('/storefronts/elora'))).body.store;
    const logo = await pub.get(store.logo.url);
    expect(logo.status).toBe(200);
    expect(logo.headers['content-security-policy']).toContain('sandbox');

    const [[hidden]] = await pool.execute('SELECT storage_key FROM media_assets WHERE id = ?', [
      ids.hiddenImage,
    ]);
    expect((await pub.get(api(`/media/${hidden.storage_key}`))).status).toBe(404);
    expect((await pub.get(api('/media/..%2F..%2Fsecret.png'))).status).toBe(404);

    const owner = await signIn('eloraOwner');
    await owner.patch(api(`/businesses/${biz.elora}/storefront/status`), { status: 'draft' });
    expect((await pub.get(store.logo.url)).status).toBe(404);
    expect((await pub.get(api('/storefronts/elora'))).status).toBe(404);
    await owner.patch(api(`/businesses/${biz.elora}/storefront/status`), { status: 'published' });
  });

  it('keeps branding scoped per tenant', async () => {
    const elora = await signIn('eloraOwner');
    const noksha = await signIn('nokshaOwner');
    const a = (await elora.get(api(`/businesses/${biz.elora}/storefront`))).body.storefront;
    const b = (await noksha.get(api(`/businesses/${biz.noksha}/storefront`))).body.storefront;
    expect(a).toMatchObject({ slug: 'elora', accentColor: '#603547' });
    expect(a.logo.id).toBe(ids.logo);
    expect(b).toMatchObject({
      slug: 'noksha',
      accentColor: '#214d40',
      logo: null,
      status: 'draft',
    });
    expect((await noksha.get(api(`/businesses/${biz.elora}/storefront`))).status).toBe(404);
    expect((await noksha.get(api(`/businesses/${biz.elora}/storefront/products`))).status).toBe(
      404,
    );
    const nokshaProducts = await noksha.get(api(`/businesses/${biz.noksha}/storefront/products`));
    expect(nokshaProducts.body.items).toEqual([]);
  });

  it('stores a look per tenant and exposes it publicly (E02)', async () => {
    const owner = await signIn('eloraOwner');
    const saved = await owner.put(
      api(`/businesses/${biz.elora}/storefront`),
      settings({ look: 'editorial', logoMediaId: ids.logo, heroMediaId: ids.bottle }),
    );
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.storefront.look).toBe('editorial');
    const bad = await owner.put(
      api(`/businesses/${biz.elora}/storefront`),
      settings({ look: 'brutalist' }),
    );
    expect(bad.status).toBe(400);
    const pub = await request(app).get(api('/storefronts/elora'));
    expect(pub.body.store.look).toBe('editorial');
    const noksha = await signIn('nokshaOwner');
    const other = await noksha.get(api(`/businesses/${biz.noksha}/storefront`));
    expect(other.body.storefront.look).toBe('modern');
  });

  it('refreshes a cart by slugs, returning only visible products of that store (E02)', async () => {
    const pub = request(app);
    const res = await pub.get(
      api(
        '/storefronts/elora/products?slugs=amber-noir-50-ml,secret-draft,amber-noir-50-ml-2,nope',
      ),
    );
    expect(res.status).toBe(200);
    expect(res.body.items.map((p) => p.slug).sort()).toEqual([
      'amber-noir-50-ml',
      'amber-noir-50-ml-2',
    ]);
    expect(res.body.items.find((p) => p.slug === 'amber-noir-50-ml-2').inStock).toBe(false);
    const many = Array.from({ length: 31 }, (_, i) => `p-${i}`).join(',');
    expect((await pub.get(api(`/storefronts/elora/products?slugs=${many}`))).status).toBe(400);
    expect((await pub.get(api('/storefronts/elora/products?slugs=Bad%20Slug'))).status).toBe(400);
    expect((await pub.get(api('/storefronts/noksha/products?slugs=amber-noir-50-ml'))).status).toBe(
      404,
    );
  });
});
