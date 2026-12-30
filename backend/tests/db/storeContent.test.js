import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { purgeOperationalData } from '../../src/db/retention.js';
import { createMemoryMailer } from '../../src/shared/mail/mailer.js';
import { STRONG_PASSWORD, browser, buildDbApp } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

// Commerce 2.2 E02B gate: campaigns stay hidden and leave checkout unchanged, quote previews,
// verified-purchase reviews, private moderation, published-only content, contact messages,
// newsletter opt-in/unsubscribe and tenant isolation. Synthetic data; in-memory mail.

let pool;
let app;
let mailer;
const biz = {};
const store = {};
const users = {};
const api = (path) => `/api/v1${path}`;
const admin = (id, path = '') => api(`/businesses/${id}/storefront${path}`);
const shop = (path, slug = 'elora-co') => api(`/storefronts/${slug}${path}`);

async function client(name) {
  const c = await browser(app);
  if (!users[name]) {
    const email = uniqueEmail(name);
    const res = await c.post(api('/auth/register'), { name, email, password: STRONG_PASSWORD });
    expect(res.status).toBe(201);
    users[name] = { email, id: res.body.user.id };
    return c;
  }
  const res = await c.post(api('/auth/login'), {
    email: users[name].email,
    password: STRONG_PASSWORD,
  });
  expect(res.status).toBe(200);
  return c;
}

const ok = (res, status = 200) => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return res.body;
};

async function product(owner, businessId, body) {
  const { product: created } = ok(
    await owner.post(api(`/businesses/${businessId}/products`), body),
    201,
  );
  const shown = ok(
    await owner.patch(admin(businessId, `/products/${created.id}`), { visible: true }),
  );
  return { id: created.id, slug: shown.product.slug };
}

async function openStore(owner, businessId, slug) {
  const saved = ok(
    await owner.put(admin(businessId), {
      slug,
      accentColor: '#603547',
      deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: '1–2 days' }],
      aiChatEnabled: false,
    }),
  );
  ok(await owner.patch(admin(businessId, '/status'), { status: 'published' }));
  return saved.storefront.deliveryOptions[0].id;
}

/** A guest order placed through the real checkout; returns its tracking token and database id. */
async function placeOrder(items, expectedTotal) {
  const guest = await browser(app);
  const body = ok(
    await guest.post(shop('/orders'), {
      requestKey: `e02b-key-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      items,
      deliveryOptionId: store.option,
      contact: { name: 'Nusrat Jahan', phone: '01711-000111', email: 'nusrat@example.test' },
      address: { line: 'House 12, Road 5', city: 'Dhaka' },
      expectedTotal,
    }),
    201,
  );
  const [[row]] = await pool.execute(
    'SELECT id, customer_id FROM orders WHERE order_number = ? AND business_id = ?',
    [body.order.orderNumber, biz.elora],
  );
  return { token: body.tracking.token, id: row.id, customerId: String(row.customer_id) };
}

const deliver = (order) =>
  pool.execute("UPDATE orders SET status = 'delivered' WHERE id = ?", [order.id]);

const promotion = (over = {}) => ({
  name: 'Winter offer',
  kind: 'percent',
  percent: '10',
  scope: 'store',
  ...over,
});

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  mailer = createMemoryMailer();
  ({ app } = buildDbApp(pool, {
    mailer,
    overrides: { CHECKOUT_ORDERS_PER_10_MIN: '1000' },
  }));
  const owner = await client('eloraOwner');
  biz.elora = ok(await owner.post(api('/businesses'), { name: 'Elora Co' }), 201).business.id;
  store.kurti = await product(owner, biz.elora, {
    name: 'Cotton Kurti',
    sku: 'ELA-KURTI',
    category: 'Clothing',
    price: '1250',
    cost: '600',
    stockQty: 30,
  });
  store.scent = await product(owner, biz.elora, {
    name: 'Rose Attar',
    sku: 'ELA-ATTAR',
    category: 'Perfume',
    price: '999.99',
    cost: '300',
    stockQty: 30,
  });
  store.option = await openStore(owner, biz.elora, 'elora-co');

  const other = await client('nokshaOwner');
  biz.noksha = ok(await other.post(api('/businesses'), { name: 'Noksha' }), 201).business.id;
  store.other = await product(other, biz.noksha, {
    name: 'Jute Bag',
    sku: 'NOK-BAG',
    price: '500',
    stockQty: 3,
  });
  await openStore(other, biz.noksha, 'noksha');

  await client('manager');
  await client('agent');
  for (const role of ['manager', 'agent']) {
    await pool.execute(
      "INSERT INTO business_members (business_id,user_id,role,status) VALUES (?,?,?,'active')",
      [biz.elora, users[role].id, role],
    );
  }
});

afterAll(async () => {
  if (!pool) return;
  await resetTestDatabase(pool);
  await pool.end();
});

describe('shop filters', () => {
  const facets = async (slug) => (await browser(app)).get(shop('/facets', slug));

  it('counts only what each store shows', async () => {
    const owner = await client('eloraOwner');
    const hidden = ok(
      await owner.post(api(`/businesses/${biz.elora}/products`), {
        name: 'Unlisted Saree',
        sku: 'ELA-HIDDEN',
        category: 'Secret range',
        price: '9000',
        stockQty: 1,
      }),
      201,
    ).product;
    const brand = 'UPDATE products SET brand = ? WHERE id = ?';
    await pool.execute(brand, ['Secret brand', hidden.id]);
    await pool.execute(brand, ['Elora', store.kurti.id]);
    const body = ok(await facets('elora-co'));
    expect(body.categories).toEqual([
      { name: 'Clothing', count: 1, image: null },
      { name: 'Perfume', count: 1, image: null },
    ]);
    expect(body.brands).toEqual([{ name: 'Elora', count: 1 }]);
    expect(Number(body.maxPrice)).toBe(1250);
    expect(JSON.stringify(body)).not.toMatch(/Secret|cost|sku/i);

    const other = ok(await facets('noksha'));
    expect(other.categories).toEqual([]);
    expect(Number(other.maxPrice)).toBe(500);
    expect((await facets('no-such-store')).status).toBe(404);
  });
});

describe('promotions', () => {
  it('saves drafts, refuses activation and leaves the live quote alone', async () => {
    const owner = await client('eloraOwner');
    const collection = ok(
      await owner.post(admin(biz.elora, '/collections'), { name: 'Gifts' }),
      201,
    ).collection;
    const saved = ok(
      await owner.post(
        admin(biz.elora, '/promotions'),
        promotion({
          code: 'winter20',
          percent: '20',
          maxDiscount: '300',
          scope: 'selected',
          targets: [
            { type: 'category', key: 'Clothing' },
            { type: 'product', key: store.kurti.id },
            { type: 'collection', key: collection.id },
          ],
          startsAt: '2027-01-01T00:00',
          endsAt: '2027-02-01T00:00',
        }),
      ),
      201,
    );
    expect(saved.currency).toBe('BDT');
    const [mine] = saved.promotions;
    expect(mine).toMatchObject({ code: 'WINTER20', status: 'draft', startsAt: '2027-01-01T00:00' });

    const preview = (at) =>
      owner.post(admin(biz.elora, '/promotions/preview'), {
        items: [
          { slug: store.kurti.slug, quantity: 2 },
          { slug: store.scent.slug, quantity: 1 },
        ],
        code: 'WINTER20',
        at,
      });
    // The kurti matches both a category and a product target: discounted once, then capped.
    const during = ok(await preview('2027-01-15T12:00'));
    expect(during).toMatchObject({
      subtotal: '3499.99',
      discount: '300.00',
      deliveryFee: '80.00',
      total: '3279.99',
      coupon: { applied: true },
    });
    expect(during.lines.map((l) => l.discount)).toEqual(['300.00', '0.00']);
    expect(ok(await preview('2027-02-02T00:00')).coupon.reason).toBe('expired');

    const guest = await browser(app);
    const quote = ok(
      await guest.post(shop('/checkout/quote'), {
        items: [{ slug: store.kurti.slug, quantity: 2 }],
        deliveryOptionId: store.option,
      }),
    );
    expect(quote.total ?? quote.quote.total).toBe('2580.00');
    // A draft's code is unknown to shoppers.
    const coupon = ok(
      await guest.post(shop('/checkout/quote'), {
        items: [{ slug: store.kurti.slug, quantity: 2 }],
        code: 'WINTER20',
      }),
    );
    expect(coupon.quote).toMatchObject({
      discount: '0.00',
      coupon: { applied: false, reason: 'unknown_code' },
    });
  });

  it('rejects invalid rules, duplicate codes and another store’s items', async () => {
    const owner = await client('eloraOwner');
    const create = (body) => owner.post(admin(biz.elora, '/promotions'), body);
    for (const bad of [
      promotion({ percent: '101' }),
      promotion({ kind: 'fixed' }),
      promotion({ scope: 'selected' }),
      promotion({ startsAt: '2027-02-01T00:00', endsAt: '2027-01-01T00:00' }),
      promotion({ timeZone: 'Mars/Base' }),
      promotion({ code: 'WINTER20' }),
      promotion({ scope: 'selected', targets: [{ type: 'product', key: store.other.id }] }),
    ]) {
      expect((await create(bad)).status).toBe(400);
    }
    const manager = await client('manager');
    expect((await manager.get(admin(biz.elora, '/promotions'))).status).toBe(200);
    expect((await manager.post(admin(biz.elora, '/promotions'), promotion())).status).toBe(403);

    const other = await client('nokshaOwner');
    expect(ok(await other.get(admin(biz.noksha, '/promotions'))).promotions).toEqual([]);
    const [mine] = ok(await owner.get(admin(biz.elora, '/promotions'))).promotions;
    expect((await other.delete(admin(biz.noksha, `/promotions/${mine.id}`))).status).toBe(404);
    expect((await other.get(admin(biz.elora, '/promotions'))).status).toBe(404);
  });
});

describe('verified reviews', () => {
  const review = (order, itemId, over = {}) => ({
    token: order.token,
    itemId,
    rating: 4,
    name: 'Nusrat',
    body: 'Soft cotton, true to size.',
    ...over,
  });

  it('needs a delivered order and keeps the review private until published', async () => {
    const order = await placeOrder([{ slug: store.kurti.slug, quantity: 1 }], '1330');
    const guest = await browser(app);
    expect(ok(await guest.post(shop('/reviews/items'), { token: order.token }))).toEqual({
      delivered: false,
      items: [],
    });
    const early = await guest.post(shop('/reviews'), review(order, '1'));
    expect(early.status).toBe(409);

    await deliver(order);
    const { items } = ok(await guest.post(shop('/reviews/items'), { token: order.token }));
    expect(items).toEqual([{ itemId: expect.any(String), name: 'Cotton Kurti', reviewed: false }]);
    store.itemId = items[0].itemId;

    // False claims: no token, a made-up token, another store's address, another order's line.
    expect(
      (await guest.post(shop('/reviews'), review({ token: 'a'.repeat(43) }, store.itemId))).status,
    ).toBe(404);
    expect((await guest.post(shop('/reviews', 'noksha'), review(order, store.itemId))).status).toBe(
      404,
    );
    expect((await guest.post(shop('/reviews'), review(order, '999999'))).status).toBe(404);
    expect(
      (await guest.post(shop('/reviews'), review(order, store.itemId, { rating: 6 }))).status,
    ).toBe(400);
    expect(
      (
        await guest.post(
          shop('/reviews'),
          review(order, store.itemId, { body: 'See www.spam.test' }),
        )
      ).status,
    ).toBe(400);

    ok(await guest.post(shop('/reviews'), review(order, store.itemId)), 202);
    expect((await guest.post(shop('/reviews'), review(order, store.itemId))).status).toBe(409);

    const page = () => guest.get(shop(`/products/${store.kurti.slug}/community`));
    expect(ok(await page())).toMatchObject({ rating: { count: 0, average: null }, reviews: [] });
    // The stars on product cards follow the same moderation.
    const card = async () =>
      ok(await guest.get(shop('/products'))).items.find((p) => p.slug === store.kurti.slug).rating;
    expect(await card()).toBeNull();

    const manager = await client('manager');
    const [pending] = ok(await manager.get(admin(biz.elora, '/reviews?status=pending'))).reviews;
    const agent = await client('agent');
    expect(
      (await agent.patch(admin(biz.elora, `/reviews/${pending.id}`), { status: 'published' }))
        .status,
    ).toBe(403);
    const other = await client('nokshaOwner');
    expect(
      (await other.patch(admin(biz.noksha, `/reviews/${pending.id}`), { status: 'published' }))
        .status,
    ).toBe(404);

    ok(
      await manager.patch(admin(biz.elora, `/reviews/${pending.id}`), {
        status: 'published',
        response: 'Thank you!',
      }),
    );
    const shown = ok(await page());
    expect(shown.rating).toMatchObject({ count: 1, average: 4 });
    expect(shown.reviews[0]).toMatchObject({ verified: true, response: 'Thank you!' });
    expect(JSON.stringify(shown)).not.toMatch(/01711|nusrat@|order/i);
    expect(await card()).toEqual({ average: 4, count: 1 });
    store.reviewedCustomer = order.customerId;

    ok(await manager.patch(admin(biz.elora, `/reviews/${pending.id}`), { status: 'hidden' }));
    expect(ok(await page()).reviews).toEqual([]);
    expect(await card()).toBeNull();
  });

  it('is removed with the customer’s personal data', async () => {
    const owner = await client('eloraOwner');
    ok(
      await owner.post(api(`/businesses/${biz.elora}/customers/${store.reviewedCustomer}/erase`), {
        confirm: 'ERASE',
      }),
    );
    const [[row]] = await pool.execute('SELECT COUNT(*) AS n FROM product_reviews');
    expect(Number(row.n)).toBe(0);
  });
});

describe('product questions', () => {
  it('publishes only what staff publish, with the store’s answer', async () => {
    const guest = await browser(app);
    const ask = (body) => guest.post(shop(`/products/${store.kurti.slug}/questions`), body);
    ok(await ask({ name: 'Rafi', question: 'Is this pre-washed?' }), 202);
    ok(await ask({ name: 'Bot', question: 'Buy followers', website: 'spam.test' }), 202);
    const page = () => guest.get(shop(`/products/${store.kurti.slug}/community`));
    expect(ok(await page()).questions).toEqual([]);

    const owner = await client('eloraOwner');
    const { questions } = ok(await owner.get(admin(biz.elora, '/questions')));
    expect(questions).toHaveLength(1);
    ok(
      await owner.patch(admin(biz.elora, `/questions/${questions[0].id}`), {
        status: 'published',
        answer: 'Yes, it is.',
      }),
    );
    expect(ok(await page()).questions[0]).toMatchObject({ name: 'Rafi', answer: 'Yes, it is.' });
    expect((await guest.get(shop(`/products/${store.other.slug}/community`))).status).toBe(404);
  });
});

describe('published content', () => {
  const entry = (over) => ({
    kind: 'journal',
    title: 'Winter edit',
    slug: 'winter-edit',
    body: 'Our notes.',
    ...over,
  });

  it('shows nothing until published, and only the owner can publish or change it', async () => {
    const guest = await browser(app);
    const flags = async () => ok(await guest.get(shop(''))).store.content;
    expect(await flags()).toEqual({ about: false, faq: false, journal: false });
    expect(ok(await guest.get(shop('/content')))).toEqual({ about: null, faq: [], journal: [] });

    const manager = await client('manager');
    const { entries } = ok(await manager.post(admin(biz.elora, '/content'), entry()), 201);
    const id = entries[0].id;
    expect((await guest.get(shop('/content/journal/winter-edit'))).status).toBe(404);
    expect(
      (await manager.patch(admin(biz.elora, `/content/${id}/status`), { status: 'published' }))
        .status,
    ).toBe(403);

    const owner = await client('eloraOwner');
    ok(await owner.patch(admin(biz.elora, `/content/${id}/status`), { status: 'published' }));
    expect(ok(await guest.get(shop('/content/journal/winter-edit'))).post.title).toBe(
      'Winter edit',
    );
    expect(await flags()).toMatchObject({ journal: true, about: false });
    expect(
      (await manager.put(admin(biz.elora, `/content/${id}`), entry({ body: 'x' }))).status,
    ).toBe(403);
    expect((await manager.delete(admin(biz.elora, `/content/${id}`))).status).toBe(403);
    expect((await owner.post(admin(biz.elora, '/content'), entry())).status).toBe(409);
    expect((await guest.get(shop('/content/journal/winter-edit', 'noksha'))).status).toBe(404);

    const faq = ok(
      await owner.post(admin(biz.elora, '/content'), {
        kind: 'faq',
        title: 'Do you deliver outside Dhaka?',
        body: 'Not yet.',
      }),
      201,
    ).entries.find((e) => e.kind === 'faq');
    ok(await owner.patch(admin(biz.elora, `/content/${faq.id}/status`), { status: 'published' }));
    expect(ok(await guest.get(shop('/content'))).faq).toEqual([
      { question: 'Do you deliver outside Dhaka?', answer: 'Not yet.' },
    ]);
  });
});

describe('contact messages', () => {
  it('reach signed-in staff only', async () => {
    const guest = await browser(app);
    ok(
      await guest.post(shop('/contact'), {
        name: 'Tania',
        email: 'tania@example.test',
        message: 'Do you gift wrap orders?',
      }),
      202,
    );
    const agent = await client('agent');
    const { messages } = ok(await agent.get(admin(biz.elora, '/contact-messages')));
    expect(messages).toHaveLength(1);
    ok(
      await agent.patch(admin(biz.elora, `/contact-messages/${messages[0].id}`), {
        status: 'done',
      }),
    );
    expect((await guest.get(admin(biz.elora, '/contact-messages'))).status).toBe(401);
    const other = await client('nokshaOwner');
    expect(ok(await other.get(admin(biz.noksha, '/contact-messages'))).messages).toEqual([]);
    expect(
      (
        await other.patch(admin(biz.noksha, `/contact-messages/${messages[0].id}`), {
          status: 'new',
        })
      ).status,
    ).toBe(404);
  });
});

describe('newsletter', () => {
  const email = 'reader@example.test';
  const tokenFrom = (message, action) =>
    message.text.match(new RegExp(`newsletter#${action}=([A-Za-z0-9_-]{43})`))[1];
  const rows = async () => {
    const [found] = await pool.execute(
      'SELECT status FROM newsletter_subscribers WHERE email = ?',
      [email],
    );
    return found.map((r) => r.status);
  };

  it('confirms by email, ignores duplicates and unsubscribes', async () => {
    const guest = await browser(app);
    const subscribe = () => guest.post(shop('/newsletter'), { email });
    mailer.messages.length = 0;
    const first = ok(await subscribe(), 202);
    expect(first).toEqual({ received: true, delivery: 'unverified' });
    expect(await rows()).toEqual(['pending']);
    const stale = tokenFrom(mailer.messages[0], 'confirm');
    // A second request replaces the link and does not add a row.
    ok(await subscribe(), 202);
    expect(await rows()).toEqual(['pending']);
    const fresh = tokenFrom(mailer.messages[1], 'confirm');
    expect((await guest.post(shop('/newsletter/confirm'), { token: stale })).status).toBe(400);
    expect((await guest.post(shop('/newsletter/confirm', 'noksha'), { token: fresh })).status).toBe(
      400,
    );
    ok(await guest.post(shop('/newsletter/confirm'), { token: fresh }));

    expect(ok(await subscribe(), 202)).toEqual(first);
    expect(mailer.messages).toHaveLength(2);
    // Nobody can keep sending mail to one address.
    expect((await subscribe()).status).toBe(429);

    const unsubscribe = tokenFrom(mailer.messages[1], 'unsubscribe');
    ok(await guest.post(shop('/newsletter/unsubscribe'), { token: unsubscribe }));
    ok(await guest.post(shop('/newsletter/unsubscribe'), { token: unsubscribe }));
    expect(await rows()).toEqual(['unsubscribed']);

    const owner = await client('eloraOwner');
    const summary = ok(await owner.get(admin(biz.elora, '/newsletter')));
    expect(summary).toMatchObject({ unsubscribed: 1, subscribed: 0, delivery: 'unverified' });
    expect(JSON.stringify(summary)).not.toContain(email);
  });

  it('expires unconfirmed sign-ups and old contact messages', async () => {
    const guest = await browser(app);
    ok(await guest.post(shop('/newsletter'), { email: 'never@example.test' }), 202);
    await pool.execute(
      "UPDATE newsletter_subscribers SET updated_at = updated_at - INTERVAL '8 days' WHERE status = 'pending'",
    );
    await pool.execute("UPDATE contact_messages SET created_at = created_at - INTERVAL '366 days'");
    const result = await purgeOperationalData(pool);
    expect(result.unconfirmedSubscribersDeleted).toBe(1);
    expect(result.contactMessagesDeleted).toBe(1);
  });
});

describe('theme sections', () => {
  it('hides an empty reviews block and offers sign-up', async () => {
    const owner = await client('eloraOwner');
    const editor = ok(await owner.get(admin(biz.elora, '/editor')));
    expect(editor.options.plannedSections.map((p) => p.type)).toEqual([]);
    const document = {
      ...editor.defaults.document,
      sections: [
        { ...editor.defaults.sections.reviews, id: 'reviews1' },
        { ...editor.defaults.sections.newsletter, id: 'newsletter1' },
      ],
    };
    const preview = ok(await owner.post(admin(biz.elora, '/editor/preview'), { document }));
    expect(preview.store.theme.sections.map((s) => s.type)).toEqual(['newsletter']);
  });

  it('gives a running sale the server time, so the countdown ignores the visitor’s clock', async () => {
    const owner = await client('eloraOwner');
    const editor = ok(await owner.get(admin(biz.elora, '/editor')));
    const document = {
      ...editor.defaults.document,
      sections: [{ ...editor.defaults.sections.sale, id: 'salesale' }],
    };
    const sections = async () =>
      ok(await owner.post(admin(biz.elora, '/editor/preview'), { document })).store.theme.sections;
    expect(await sections()).toEqual([]);

    const { promotions } = ok(
      await owner.post(admin(biz.elora, '/promotions'), promotion({ name: 'Week offer' })),
      201,
    );
    const offer = promotions.find((p) => p.name === 'Week offer');
    await pool.execute("UPDATE promotions SET status = 'active' WHERE id = ?", [offer.id]);
    const [sale] = await sections();
    expect(sale.offers.map((o) => o.name)).toEqual(['Week offer']);
    expect(Math.abs(Date.parse(sale.serverTime) - Date.now())).toBeLessThan(60_000);
  });
});
