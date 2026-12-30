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

// Commerce 2.2 E01 gate: one owner's selling store (Noksha, clothing) promoted by two
// independently authorized Pages (Noksha and Elora, the latter connected to the owner's separate
// perfume business), collections, variant families, per-SKU listing grants, revocation, expired
// rights, forged identifiers and one stock balance behind two Pages. An unrelated owner is the
// negative control. Synthetic fixtures only; Meta is a stubbed fetch.

const KEY = Buffer.alloc(32, 7).toString('base64');
const PAGE_TOKEN = 'synthetic-page-token';
const api = (path) => `/api/v1${path}`;
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let pool;
let app;
let mediaDir;
let pageSequence = 700000;
const users = {};
const biz = {};
const ch = {};
const ids = {};
const store = (path = '') => api(`/businesses/${biz.noksha}/storefront${path}`);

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

const sessions = {};

/** One signed-in session per person, reused: the login limiter allows only a few attempts. */
async function signIn(name) {
  sessions[name] ??= login(name);
  return sessions[name];
}

async function login(name) {
  const client = await browser(app);
  const res = await client.post(api('/auth/login'), {
    email: users[name].email,
    password: STRONG_PASSWORD,
  });
  expect(res.status).toBe(200);
  return client;
}

async function seedChannel(businessId, name) {
  const pageId = String(pageSequence++);
  const encrypted = encryptPageToken(PAGE_TOKEN, KEY);
  const [result] = await pool.execute(
    `INSERT INTO channels
       (business_id,platform,external_account_id,display_name,token_ciphertext,token_nonce,token_auth_tag)
     VALUES (?,'facebook_messenger',?,?,?,?,?) RETURNING id`,
    [businessId, pageId, name, encrypted.ciphertext, encrypted.nonce, encrypted.authTag],
  );
  return { id: String(result.insertId), pageId };
}

async function product(client, businessId, body) {
  const res = await client.post(api(`/businesses/${businessId}/products`), {
    cost: '100.00',
    ...body,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.product.id;
}

/** Meta answers for every Page with its own id (the token is valid). */
function metaAccepts() {
  const fetchImpl = vi.fn(async (url) => {
    const pageId = new URL(url).pathname.split('/').pop();
    return json({ id: pageId, name: 'Page' });
  });
  vi.stubGlobal('fetch', fetchImpl);
  return fetchImpl;
}

function metaRejects() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json({ error: { code: 190, message: 'Invalid token' } }, 400)),
  );
}

const settings = (slug, overrides = {}) => ({
  slug,
  displayName: null,
  tagline: null,
  heroTitle: null,
  heroBody: null,
  accentColor: '#b4471f',
  logoMediaId: null,
  heroMediaId: null,
  contactEmail: null,
  contactPhone: null,
  contactAddress: null,
  shippingPolicy: null,
  returnsPolicy: null,
  privacyPolicy: null,
  freeDeliveryMin: null,
  deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: '1–2 days' }],
  aiChatEnabled: false,
  ...overrides,
});

const publicGet = (path) => request(app).get(api(`/storefronts/${path}`));

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  mediaDir = mkdtempSync(join(tmpdir(), 'nexops-shared-'));
  ({ app } = buildDbApp(pool, {
    overrides: { TOKEN_ENCRYPTION_KEY: KEY, MEDIA_LOCAL_DIR: mediaDir },
  }));
  for (const name of ['owner', 'manager', 'outsider']) await register(name);
  const owner = await signIn('owner');
  biz.noksha = (await owner.post(api('/businesses'), { name: 'Noksha' })).body.business.id;
  biz.elora = (await owner.post(api('/businesses'), { name: 'Elora' })).body.business.id;
  biz.spare = (await owner.post(api('/businesses'), { name: 'Spare Shop' })).body.business.id;
  const outsider = await signIn('outsider');
  biz.outsider = (await outsider.post(api('/businesses'), { name: 'Outsider' })).body.business.id;
  await pool.execute(
    "INSERT INTO business_members (business_id, user_id, role, status) VALUES (?, ?, 'manager', 'active')",
    [biz.noksha, users.manager.id],
  );
  ch.noksha = await seedChannel(biz.noksha, 'Noksha');
  ch.elora = await seedChannel(biz.elora, 'Elora');
  ch.outsider = await seedChannel(biz.outsider, 'Outsider Page');

  ids.shirtM = await product(owner, biz.noksha, {
    name: 'Black Shirt M',
    sku: 'NK-SH-BLK-M',
    category: 'Shirt',
    price: '1000.00',
    stockQty: 10,
  });
  ids.shirtL = await product(owner, biz.noksha, {
    name: 'Black Shirt L',
    sku: 'NK-SH-BLK-L',
    category: 'Shirt',
    price: '1050.00',
    stockQty: 0,
  });
  ids.tee = await product(owner, biz.noksha, {
    name: 'Plain Tee',
    sku: 'NK-TS-001',
    category: 'T-shirt',
    price: '500.00',
    stockQty: 20,
  });
  ids.oud50 = await product(owner, biz.elora, {
    name: 'Midnight Oud 50 ml',
    sku: 'EL-OUD-50',
    category: 'Perfume',
    price: '1500.00',
    cost: '600.00',
    stockQty: 5,
  });
  ids.oud100 = await product(owner, biz.elora, {
    name: 'Midnight Oud 100 ml',
    sku: 'EL-OUD-100',
    category: 'Perfume',
    price: '2400.00',
    stockQty: 3,
  });
  ids.gift = await product(owner, biz.elora, {
    name: 'Gift Box',
    sku: 'EL-GIFT-1',
    category: 'Gift Set',
    price: '900.00',
    stockQty: 4,
  });
  ids.archived = await product(owner, biz.elora, {
    name: 'Old Attar',
    sku: 'EL-OLD-1',
    category: 'Perfume',
    price: '300.00',
    stockQty: 0,
  });
  await pool.execute("UPDATE products SET status = 'archived' WHERE id = ?", [ids.archived]);
  ids.outsiderProduct = await product(outsider, biz.outsider, {
    name: 'Outsider Bag',
    sku: 'OUT-1',
    category: 'Bag',
    price: '700.00',
    stockQty: 9,
  });
}, 90_000);

afterEach(() => {
  vi.unstubAllGlobals();
});

afterAll(async () => {
  await resetTestDatabase(pool);
  await pool.end();
  rmSync(mediaDir, { recursive: true, force: true });
});

describe('Commerce 2.2 variants and collections', () => {
  it('groups existing SKUs into a size/colour family with unique combinations', async () => {
    const owner = await signIn('owner');
    const created = await owner.post(store('/families'), {
      name: 'Classic Black Shirt',
      optionNames: ['Size', 'Color'],
    });
    expect(created.status).toBe(201);
    ids.shirtFamily = created.body.family.id;

    const assign = (productId, options) =>
      owner.patch(store(`/products/${productId}`), {
        variant: { familyId: ids.shirtFamily, options },
        brand: 'Noksha',
      });
    expect((await assign(ids.shirtM, { Size: 'M', Color: 'Black' })).status).toBe(200);
    const second = await assign(ids.shirtL, { Size: 'L', Color: 'Black' });
    expect(second.status).toBe(200);
    expect(second.body.product).toMatchObject({
      brand: 'Noksha',
      variant: { familyId: ids.shirtFamily, options: { Size: 'L', Color: 'Black' } },
    });

    const clash = await assign(ids.tee, { Size: 'm', Color: 'black' });
    expect(clash.status).toBe(409);
    expect(clash.body.error.code).toBe('VARIANT_TAKEN');
    const wrongKeys = await assign(ids.tee, { Volume: '50 ml' });
    expect(wrongKeys.status).toBe(422);

    const families = await owner.get(store('/families'));
    const family = families.body.families.find((f) => f.id === ids.shirtFamily);
    // Parent totals are derived from the SKUs; the simple product stays simple.
    expect(family.totals).toEqual({
      variantCount: 2,
      stockQty: 10,
      inStockVariants: 1,
      priceMin: '1000.00',
      priceMax: '1050.00',
    });
    const list = await owner.get(store('/products?search=Plain'));
    expect(list.body.items[0].variant).toBeNull();

    // Options are fixed while variants use the family.
    const rename = await owner.patch(store(`/families/${ids.shirtFamily}`), {
      optionNames: ['Fit'],
    });
    expect(rename.body.error.code).toBe('FAMILY_IN_USE');
  });

  it('keeps an Elora bottle-volume family independent in its own business', async () => {
    const owner = await signIn('owner');
    const elora = (path) => api(`/businesses/${biz.elora}/storefront${path}`);
    const family = await owner.post(elora('/families'), {
      name: 'Midnight Oud',
      optionNames: ['Volume'],
    });
    expect(family.status).toBe(201);
    ids.oudFamily = family.body.family.id;
    for (const [productId, volume] of [
      [ids.oud50, '50 ml'],
      [ids.oud100, '100 ml'],
    ]) {
      const res = await owner.patch(elora(`/products/${productId}`), {
        variant: { familyId: ids.oudFamily, options: { Volume: volume } },
      });
      expect(res.status).toBe(200);
    }
    // A family of another business cannot be used.
    const forged = await owner.patch(store(`/products/${ids.tee}`), {
      variant: { familyId: ids.oudFamily, options: { Volume: '50 ml' } },
    });
    expect(forged.status).toBe(422);
    expect(forged.body.error.code).toBe('FAMILY_NOT_FOUND');
  });

  it('creates collections with unique addresses per store', async () => {
    const owner = await signIn('owner');
    for (const name of ['Clothing', 'Perfume', 'Gifts']) {
      const res = await owner.post(store('/collections'), { name });
      expect(res.status).toBe(201);
      ids[`col${name}`] = res.body.collection.id;
    }
    const dup = await owner.post(store('/collections'), {
      name: 'Clothing again',
      slug: 'clothing',
    });
    expect(dup.status).toBe(409);
    const outsider = await signIn('outsider');
    const theirs = await outsider.post(api(`/businesses/${biz.outsider}/storefront/collections`), {
      name: 'Clothing',
    });
    expect(theirs.status).toBe(201);
    ids.outsiderCollection = theirs.body.collection.id;
    // Another tenant's collection id is refused.
    const forged = await owner.patch(store(`/products/${ids.tee}`), {
      collectionIds: [ids.outsiderCollection],
    });
    expect(forged.status).toBe(422);
  });
});

describe('Commerce 2.2 Page links', () => {
  it('previews a Page link without saving anything', async () => {
    metaAccepts();
    const owner = await signIn('owner');
    const res = await owner.post(store('/pages'), { channelId: ch.elora.id, preview: true });
    expect(res.status).toBe(200);
    expect(res.body.preview.ok).toBe(true);
    expect(res.body.preview.page).toEqual({ name: 'Elora', business: 'Elora' });
    const [[{ count }]] = await pool.query('SELECT COUNT(*) AS count FROM store_page_links');
    expect(Number(count)).toBe(0);
  });

  it('links the store’s own Page and another owned business’s Page, audited on both sides', async () => {
    const fetchImpl = metaAccepts();
    const owner = await signIn('owner');
    const own = await owner.post(store('/pages'), {
      channelId: ch.noksha.id,
      defaultCollectionId: ids.colClothing,
    });
    expect(own.status, JSON.stringify(own.body)).toBe(200);
    expect(own.body.link).toMatchObject({ ref: 'noksha', state: 'active', sameBusiness: true });
    ids.linkNoksha = own.body.link.id;

    const cross = await owner.post(store('/pages'), {
      channelId: ch.elora.id,
      defaultCollectionId: ids.colPerfume,
    });
    expect(cross.status).toBe(200);
    expect(cross.body.link).toMatchObject({ ref: 'elora', sameBusiness: false });
    ids.linkElora = cross.body.link.id;
    // The Page token went to Meta only, read-only, for the Page's own id.
    expect(fetchImpl.mock.calls.at(-1)[0].pathname).toMatch(new RegExp(`/${ch.elora.pageId}$`));
    expect(fetchImpl.mock.calls.at(-1)[1].method).toBe('GET');

    const [audits] = await pool.execute(
      "SELECT business_id FROM audit_logs WHERE action = 'storefront.page_linked' AND resource_id = ?",
      [ids.linkElora],
    );
    expect(audits.map((a) => String(a.business_id)).sort()).toEqual([biz.noksha, biz.elora].sort());
    // Messenger data stays where it was.
    const [[channel]] = await pool.execute(
      'SELECT business_id, status FROM channels WHERE id = ?',
      [ch.elora.id],
    );
    expect([String(channel.business_id), channel.status]).toEqual([biz.elora, 'connected']);
  });

  it('rejects duplicate links, wrong owners, other stores and rejected Page rights', async () => {
    metaAccepts();
    const owner = await signIn('owner');
    const dup = await owner.post(store('/pages'), { channelId: ch.elora.id });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('PAGE_ALREADY_LINKED');

    const spare = await owner.post(api(`/businesses/${biz.spare}/storefront/pages`), {
      channelId: ch.noksha.id,
    });
    expect(spare.status).toBe(409);
    expect(spare.body.error.code).toBe('PAGE_LINKED_ELSEWHERE');

    // The owner cannot link a Page of a business they do not own (forged id: not found).
    const forged = await owner.post(store('/pages'), { channelId: ch.outsider.id });
    expect(forged.status).toBe(404);
    // The outsider cannot attach the owner's Page to their own store.
    const outsider = await signIn('outsider');
    const theft = await outsider.post(api(`/businesses/${biz.outsider}/storefront/pages`), {
      channelId: ch.elora.id,
    });
    expect(theft.status).toBe(404);
    // A manager sees the links (to promote products) but cannot change them.
    const manager = await signIn('manager');
    const seen = await manager.get(store('/pages'));
    expect(seen.status).toBe(200);
    expect(seen.body.eligible).toEqual([]);
    expect((await manager.post(store('/pages'), { channelId: ch.noksha.id })).status).toBe(403);

    metaRejects();
    const ownPage = await seedChannel(biz.spare, 'Spare Page');
    const rejected = await owner.post(api(`/businesses/${biz.spare}/storefront/pages`), {
      channelId: ownPage.id,
    });
    expect(rejected.status).toBe(409);
    expect(rejected.body.error.code).toBe('PAGE_RIGHTS_REJECTED');
    const [[{ count }]] = await pool.execute(
      'SELECT COUNT(*) AS count FROM store_page_links WHERE store_business_id = ?',
      [biz.spare],
    );
    expect(Number(count)).toBe(0);
  });
});

describe('Commerce 2.2 listing grants', () => {
  it('lists only owned source businesses and never exposes source cost', async () => {
    const owner = await signIn('owner');
    const sources = await owner.get(store('/sources'));
    expect(sources.body.sources.map((s) => s.name).sort()).toEqual(['Elora', 'Spare Shop']);
    const products = await owner.get(store(`/sources/${biz.elora}/products`));
    expect(products.status).toBe(200);
    expect(JSON.stringify(products.body)).not.toContain('cost');
    expect(JSON.stringify(products.body)).not.toContain('600.00');
    const outsiderSource = await owner.get(store(`/sources/${biz.outsider}/products`));
    expect(outsiderSource.status).toBe(404);
  });

  it('previews then grants selected SKUs; archived, missing and duplicate SKUs are blocked', async () => {
    const owner = await signIn('owner');
    const body = {
      sourceBusinessId: biz.elora,
      productIds: [ids.oud50, ids.oud100, ids.gift, ids.archived, ids.outsiderProduct],
    };
    const preview = await owner.post(store('/listings'), { ...body, preview: true });
    expect(preview.status).toBe(200);
    expect(preview.body.preview.grantable.map((g) => g.sku)).toEqual([
      'EL-OUD-50',
      'EL-OUD-100',
      'EL-GIFT-1',
    ]);
    expect(preview.body.preview.blocked.map((b) => b.reason).sort()).toEqual([
      'archived',
      'not_found',
    ]);
    const [[before]] = await pool.query('SELECT COUNT(*) AS count FROM store_listings');
    expect(Number(before.count)).toBe(0);

    const granted = await owner.post(store('/listings'), body);
    expect(granted.status).toBe(200);
    expect(granted.body.granted).toHaveLength(3);
    const again = await owner.post(store('/listings'), {
      sourceBusinessId: biz.elora,
      productIds: [ids.gift],
    });
    expect(again.body.blocked).toEqual([
      expect.objectContaining({ productId: ids.gift, reason: 'already_listed' }),
    ]);
    // Nothing was copied: one products row per SKU, stock still in Elora.
    const [[copies]] = await pool.execute('SELECT COUNT(*) AS count FROM products WHERE sku = ?', [
      'EL-GIFT-1',
    ]);
    expect(Number(copies.count)).toBe(1);

    const listings = await owner.get(store('/listings'));
    const bySku = Object.fromEntries(listings.body.items.map((l) => [l.sku, l]));
    expect(bySku['EL-GIFT-1']).toMatchObject({
      stockOwner: { id: biz.elora, name: 'Elora' },
      state: 'active',
      published: false,
    });
    ids.listingOud50 = bySku['EL-OUD-50'].id;
    ids.listingOud100 = bySku['EL-OUD-100'].id;
    ids.listingGift = bySku['EL-GIFT-1'].id;

    // The outsider cannot grant the owner's SKUs to their store, nor see these listings.
    const outsider = await signIn('outsider');
    const forged = await outsider.post(api(`/businesses/${biz.outsider}/storefront/listings`), {
      sourceBusinessId: biz.elora,
      productIds: [ids.gift],
    });
    expect(forged.status).toBe(404);
    const theirs = await outsider.get(api(`/businesses/${biz.outsider}/storefront/listings`));
    expect(theirs.body.items).toEqual([]);
    const crossEdit = await outsider.patch(
      api(`/businesses/${biz.outsider}/storefront/listings/${ids.listingGift}`),
      { published: true },
    );
    expect(crossEdit.status).toBe(404);
  });
});

describe('Commerce 2.2 published shared store', () => {
  it('publishes own and granted items with collections and Page promotion', async () => {
    const owner = await signIn('owner');
    // A photo on the granted gift, owned by Elora.
    const upload = await owner.agent
      .post(api(`/businesses/${biz.elora}/media`))
      .set({ Origin: TEST_ORIGIN, 'X-CSRF-Token': owner.csrf, 'Content-Type': 'image/png' })
      .send(makePng({ width: 400, height: 400, rgb: [120, 60, 40] }));
    expect(upload.status, JSON.stringify(upload.body)).toBe(201);
    const photo = await owner.patch(
      api(`/businesses/${biz.elora}/storefront/products/${ids.gift}`),
      { images: [{ mediaId: upload.body.media.id, alt: 'Gift box' }] },
    );
    expect(photo.status).toBe(200);

    expect((await owner.put(store(), settings('noksha-shop'))).status).toBe(200);
    expect((await owner.patch(store('/status'), { status: 'published' })).status).toBe(200);
    expect(
      (await owner.put(api(`/businesses/${biz.outsider}/storefront`), settings('x'))).status,
    ).toBe(404);

    for (const productId of [ids.shirtM, ids.shirtL, ids.tee]) {
      const res = await owner.patch(store(`/products/${productId}`), {
        visible: true,
        collectionIds: [ids.colClothing],
        pageLinkIds: [ids.linkNoksha],
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    }
    // The manager publishes granted listings and assigns them (products.write).
    const manager = await signIn('manager');
    const oud = await manager.patch(store(`/listings/${ids.listingOud50}`), {
      published: true,
      collectionIds: [ids.colPerfume],
      pageLinkIds: [ids.linkElora],
    });
    expect(oud.status, JSON.stringify(oud.body)).toBe(200);
    expect(oud.body.listing).toMatchObject({ published: true, slug: 'midnight-oud-50-ml' });
    // The gift is promoted through BOTH Pages and sits in two collections.
    const gift = await manager.patch(store(`/listings/${ids.listingGift}`), {
      published: true,
      collectionIds: [ids.colGifts, ids.colPerfume],
      pageLinkIds: [ids.linkNoksha, ids.linkElora],
    });
    expect(gift.status).toBe(200);
    // The 100 ml stays a draft listing.
    expect((await manager.delete(store(`/listings/${ids.listingOud100}`))).status).toBe(403);
  });

  it('serves one catalog through the selling store, with strict public DTOs', async () => {
    const meta = await publicGet('noksha-shop');
    expect(meta.status).toBe(200);
    expect(meta.body.store.pages).toEqual([
      { ref: 'elora', name: 'Elora', collection: 'perfume' },
      { ref: 'noksha', name: 'Noksha', collection: 'clothing' },
    ]);
    expect(meta.body.store.collections.map((c) => c.slug)).toEqual([
      'clothing',
      'gifts',
      'perfume',
    ]);
    expect(meta.body.store.categories).toEqual(['Gift Set', 'Perfume', 'Shirt', 'T-shirt']);

    const catalog = await publicGet('noksha-shop/products?pageSize=48&sort=name');
    const names = catalog.body.items.map((i) => i.name);
    expect(names).toEqual([
      'Black Shirt L',
      'Black Shirt M',
      'Gift Box',
      'Midnight Oud 50 ml',
      'Plain Tee',
    ]);
    const gift = catalog.body.items.find((i) => i.name === 'Gift Box');
    expect(Object.keys(gift).sort()).toEqual(
      [
        'brand',
        'category',
        'currency',
        'image',
        'inStock',
        'name',
        'price',
        'rating',
        'slug',
        'variant',
      ].sort(),
    );
    expect(JSON.stringify(catalog.body)).not.toMatch(/cost|stock_qty|stockQty|600\.00|"id"/);

    // Filter counts cover shared items and leave out the draft 100 ml listing.
    const facets = await publicGet('noksha-shop/facets');
    expect(facets.body.categories.map((c) => [c.name, c.count])).toEqual([
      ['Gift Set', 1],
      ['Perfume', 1],
      ['Shirt', 2],
      ['T-shirt', 1],
    ]);

    // The granted photo is public now, served from Elora's media.
    const image = await request(app).get(gift.image.url);
    expect(image.status).toBe(200);

    const perfume = await publicGet('noksha-shop/products?collection=perfume&sort=name');
    expect(perfume.body.items.map((i) => i.name)).toEqual(['Gift Box', 'Midnight Oud 50 ml']);

    // Draft listing: hidden by slug, by cart lookup and by the 100 ml variant list.
    expect((await publicGet('noksha-shop/products/midnight-oud-100-ml')).status).toBe(404);
    const lookup = await publicGet('noksha-shop/products?slugs=midnight-oud-100-ml,gift-box');
    expect(lookup.body.items.map((i) => i.slug)).toEqual(['gift-box']);
    const oud = await publicGet('noksha-shop/products/midnight-oud-50-ml');
    expect(oud.body.product.family).toMatchObject({
      name: 'Midnight Oud',
      optionNames: ['Volume'],
      variants: [{ slug: 'midnight-oud-50-ml', options: { Volume: '50 ml' } }],
    });
    const shirt = await publicGet('noksha-shop/products/black-shirt-m');
    expect(shirt.body.product.family.variants.map((v) => [v.options, v.inStock])).toEqual([
      [{ Size: 'L', Color: 'Black' }, false],
      [{ Size: 'M', Color: 'Black' }, true],
    ]);

    // The Elora business has no store; its SKUs are not reachable anywhere else.
    expect((await publicGet('elora')).status).toBe(404);
  });

  it('pages through own and shared items without gaps or repeats, in every order', async () => {
    const list = async (query) => {
      const res = await request(app).get(api(`/storefronts/noksha-shop/products?${query}`));
      expect(res.status).toBe(200);
      return res.body;
    };
    for (const sort of ['newest', 'price_asc', 'price_desc', 'name']) {
      const all = await list(`sort=${sort}&pageSize=48`);
      expect(all.total).toBeGreaterThan(2);
      expect(all.items).toHaveLength(all.total);
      const paged = [];
      for (let page = 1; page <= all.total; page += 1)
        paged.push(...(await list(`sort=${sort}&pageSize=1&page=${page}`)).items);
      expect(paged.map((item) => item.slug)).toEqual(all.items.map((item) => item.slug));
    }
  });

  it('shows one SKU through two Pages with one stock balance', async () => {
    const owner = await signIn('owner');
    const viaNoksha = await publicGet('noksha-shop/products?ref=noksha&sort=name');
    const viaElora = await publicGet('noksha-shop/products?ref=elora&sort=name');
    expect(viaNoksha.body.items.map((i) => i.name)).toEqual([
      'Black Shirt L',
      'Black Shirt M',
      'Gift Box',
      'Plain Tee',
    ]);
    expect(viaElora.body.items.map((i) => i.name)).toEqual(['Gift Box', 'Midnight Oud 50 ml']);

    // Selling the last units is one movement on Elora's product; both Pages see it.
    const sold = await owner.post(api(`/businesses/${biz.elora}/inventory/adjustments`), {
      productId: ids.gift,
      deltaQty: -4,
      reason: 'Sold at the counter',
    });
    expect(sold.status, JSON.stringify(sold.body)).toBeLessThan(300);
    for (const ref of ['noksha', 'elora']) {
      const res = await publicGet(`noksha-shop/products?ref=${ref}&search=Gift`);
      expect(res.body.items[0].inStock).toBe(false);
    }
    const listing = (await owner.get(store('/listings?search=Gift'))).body.items[0];
    const [[source]] = await pool.execute('SELECT stock_qty FROM products WHERE id = ?', [
      ids.gift,
    ]);
    expect(listing.stockQty).toBe(0);
    expect(Number(source.stock_qty)).toBe(0);
    await owner.post(api(`/businesses/${biz.elora}/inventory/adjustments`), {
      productId: ids.gift,
      deltaQty: 4,
      reason: 'Restocked',
    });
  });

  it('expires Page rights until they are verified again', async () => {
    const owner = await signIn('owner');
    await pool.execute(
      "UPDATE store_page_links SET rights_expires_at = clock_timestamp() - INTERVAL '1 day' WHERE id = ?",
      [ids.linkElora],
    );
    const pages = await owner.get(store('/pages'));
    expect(pages.body.links.find((l) => l.id === ids.linkElora).state).toBe('expired');
    expect((await publicGet('noksha-shop')).body.store.pages.map((p) => p.ref)).toEqual(['noksha']);
    expect((await publicGet('noksha-shop/products?ref=elora')).body.items).toEqual([]);

    metaAccepts();
    const verified = await owner.post(store(`/pages/${ids.linkElora}/verify`));
    expect(verified.status).toBe(200);
    expect(verified.body.link.state).toBe('active');
    expect((await publicGet('noksha-shop/products?ref=elora')).body.items).toHaveLength(2);
  });

  it('blocks granted items while the owner rights behind them are gone', async () => {
    const owner = await signIn('owner');
    await pool.execute(
      "UPDATE business_members SET role = 'manager' WHERE business_id = ? AND user_id = ?",
      [biz.elora, users.owner.id],
    );
    try {
      const catalog = await publicGet('noksha-shop/products?pageSize=48');
      expect(catalog.body.items.map((i) => i.name)).not.toContain('Gift Box');
      expect((await publicGet('noksha-shop/products/gift-box')).status).toBe(404);
      // The Elora Page link depends on the same rights.
      expect((await publicGet('noksha-shop')).body.store.pages.map((p) => p.ref)).toEqual([
        'noksha',
      ]);
      const listing = (await owner.get(store('/listings?search=Gift'))).body.items[0];
      expect(listing).toMatchObject({ state: 'blocked', blockedReason: 'rights_lost' });
    } finally {
      await pool.execute(
        "UPDATE business_members SET role = 'owner' WHERE business_id = ? AND user_id = ?",
        [biz.elora, users.owner.id],
      );
    }
    expect((await publicGet('noksha-shop/products/gift-box')).status).toBe(200);
  });

  it('bulk-previews and applies assignments without touching blocked items', async () => {
    const owner = await signIn('owner');
    const body = {
      action: 'publish',
      items: [
        { productId: ids.tee },
        { listingId: ids.listingOud100 },
        { productId: ids.outsiderProduct },
      ],
    };
    const preview = await owner.post(store('/bulk'), { ...body, preview: true });
    expect(preview.status).toBe(200);
    expect(preview.body.results.map((r) => [r.ok, r.reason ?? null])).toEqual([
      [true, null],
      [true, null],
      [false, 'not_found'],
    ]);
    expect((await publicGet('noksha-shop/products/midnight-oud-100-ml')).status).toBe(404);

    const assign = await owner.post(store('/bulk'), {
      action: 'assign',
      items: [{ productId: ids.tee }, { listingId: ids.listingOud50 }],
      collectionIds: [ids.colGifts],
    });
    expect(assign.body.results.every((r) => r.ok)).toBe(true);
    const gifts = await publicGet('noksha-shop/products?collection=gifts&sort=name');
    expect(gifts.body.items.map((i) => i.name)).toEqual([
      'Gift Box',
      'Midnight Oud 50 ml',
      'Plain Tee',
    ]);
  });

  it('revokes a grant: the item leaves the store, the source product is untouched', async () => {
    const owner = await signIn('owner');
    const [[before]] = await pool.execute(
      'SELECT price, stock_qty, status FROM products WHERE id = ?',
      [ids.gift],
    );
    const image = (await publicGet('noksha-shop/products/gift-box')).body.product.images[0].url;
    const revoked = await owner.delete(store(`/listings/${ids.listingGift}`));
    expect(revoked.status).toBe(200);
    expect(revoked.body.listing).toMatchObject({ state: 'revoked', published: false });
    expect((await publicGet('noksha-shop/products/gift-box')).status).toBe(404);
    expect((await request(app).get(image)).status).toBe(404);
    const republish = await owner.patch(store(`/listings/${ids.listingGift}`), { published: true });
    expect(republish.status).toBe(409);
    expect(republish.body.error.code).toBe('LISTING_REVOKED');
    const [[after]] = await pool.execute(
      'SELECT price, stock_qty, status FROM products WHERE id = ?',
      [ids.gift],
    );
    expect(after).toEqual(before);
    const [audits] = await pool.execute(
      "SELECT business_id FROM audit_logs WHERE action = 'storefront.listing_revoked'",
    );
    expect(audits.map((a) => String(a.business_id)).sort()).toEqual([biz.noksha, biz.elora].sort());
  });

  it('detaches a Page without touching its Messenger connection', async () => {
    const owner = await signIn('owner');
    const res = await owner.delete(store(`/pages/${ids.linkElora}`));
    expect(res.status).toBe(200);
    expect(res.body.link.state).toBe('revoked');
    expect((await publicGet('noksha-shop')).body.store.pages.map((p) => p.ref)).toEqual(['noksha']);
    expect((await publicGet('noksha-shop/products?ref=elora')).body.items).toEqual([]);
    // Granted stock items stay sellable through the website; only the Page stopped promoting.
    expect((await publicGet('noksha-shop/products/midnight-oud-50-ml')).status).toBe(200);
    const [[channel]] = await pool.execute('SELECT status FROM channels WHERE id = ?', [
      ch.elora.id,
    ]);
    expect(channel.status).toBe('connected');

    // The Page can now be linked to another of the owner's stores.
    metaAccepts();
    const moved = await owner.post(api(`/businesses/${biz.spare}/storefront/pages`), {
      channelId: ch.elora.id,
      preview: true,
    });
    expect(moved.body.preview.ok).toBe(true);
  });

  it('keeps the unrelated owner’s draft store and items invisible', async () => {
    const outsider = await signIn('outsider');
    expect(
      (await outsider.put(api(`/businesses/${biz.outsider}/storefront`), settings('outsider-shop')))
        .status,
    ).toBe(200);
    await outsider.patch(
      api(`/businesses/${biz.outsider}/storefront/products/${ids.outsiderProduct}`),
      {
        visible: true,
      },
    );
    expect((await publicGet('outsider-shop')).status).toBe(404);
    expect((await publicGet('outsider-shop/products')).status).toBe(404);
    expect((await publicGet('noksha-shop/products/outsider-bag')).status).toBe(404);
    // The outsider's admin sees none of the owner's Pages or listings.
    const pages = await outsider.get(api(`/businesses/${biz.outsider}/storefront/pages`));
    expect(pages.body.links).toEqual([]);
    expect(pages.body.eligible.map((e) => e.pageName)).toEqual(['Outsider Page']);
  });
});
