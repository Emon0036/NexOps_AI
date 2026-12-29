#!/usr/bin/env node
/**
 * Query performance check (Commerce E08). Fills an EMPTY, migrated TEST database with a large
 * store (20,000 products, 1,000 items shared by a second store, 5,000 customers, 60,000 orders
 * with 120,000 lines) and times the real repository functions, not copies of their SQL.
 *
 *   npm run db:migrate -w backend -- --target=test
 *   node tests/perf/queryBench.mjs            # --keep leaves the rows in place
 *
 * Only TEST_DB_* is used (the same safety guard as the suites). It refuses a database that has
 * businesses in it, and removes its rows afterwards. Reports median and slowest of 15 runs.
 */
import { existsSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { parseDatabaseConfig } from '../../backend/src/config/database.js';
import { createDatabasePool } from '../../backend/src/db/pool.js';
import { assertSafeTestDatabase } from '../../backend/src/db/testDatabaseGuard.js';
import * as operations from '../../backend/src/modules/operations/operations.repository.js';
import * as checkout from '../../backend/src/modules/storefront/checkout.repository.js';
import * as storefront from '../../backend/src/modules/storefront/storefront.repository.js';

if (existsSync('backend/.env')) process.loadEnvFile('backend/.env');
const { config, issues } = parseDatabaseConfig(process.env, 'TEST_DB_');
if (!config) throw new Error(`TEST_DB_* is not configured: ${issues.join('; ')}`);
assertSafeTestDatabase(config, parseDatabaseConfig(process.env, 'DB_').config);

const RUNS = 15;
const db = createDatabasePool(config);
const keep = process.argv.includes('--keep');

const [[existing]] = await db.query('SELECT COUNT(*) AS n FROM businesses');
if (Number(existing.n) > 0 && !process.argv.includes('--reuse')) {
  await db.end();
  throw new Error('the test database is not empty; use a freshly migrated one');
}

const TABLES = [
  'collection_listings',
  'collections',
  'store_listings',
  'order_items',
  'orders',
  'customer_accounts',
  'customers',
  'products',
  'storefronts',
  'business_members',
  'businesses',
  'users',
];

/** A derived table `n` with the numbers 1..count. */
const numbers = (count) => {
  const digit =
    '(SELECT 0 d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)';
  return `(SELECT a.d + b.d*10 + c.d*100 + e.d*1000 + f.d*10000 + 1 AS i
     FROM ${digit} a, ${digit} b, ${digit} c, ${digit} e, ${digit} f HAVING i <= ${count}) n`;
};

async function seed() {
  const conn = await db.getConnection();
  const run = async (sql, params) => (await conn.query(sql, params))[0].insertId;
  try {
    const user = await run(
      "INSERT INTO users (name, email, password_hash) VALUES ('Bench','bench@example.test','x')",
    );
    const business = async (name) => {
      const id = await run('INSERT INTO businesses (name, currency) VALUES (?, ?)', [name, 'BDT']);
      await run(
        "INSERT INTO business_members (business_id, user_id, role) VALUES (?, ?, 'owner')",
        [id, user],
      );
      await run(
        "INSERT INTO storefronts (business_id, slug, status, published_at) VALUES (?, ?, 'published', NOW(3))",
        [id, name.toLowerCase()],
      );
      return id;
    };
    const store = await business('Benchmain');
    const other = await business('Benchother');
    const products = (id, count) =>
      run(
        `INSERT INTO products (business_id, name, sku, slug, category, brand, price, cost, stock_qty,
           status, storefront_visible, storefront_published_at)
         SELECT ?, CONCAT(ELT(1 + n.i % 4, 'Cotton shirt ', 'Silk saree ', 'Rose perfume ', 'Gift box '), n.i),
                CONCAT('SKU-', n.i), CONCAT('item-', n.i), CONCAT('Category ', n.i % 20),
                CONCAT('Brand ', n.i % 50), 100 + n.i % 5000, 50, n.i % 40, 'active', TRUE,
                NOW(3) - INTERVAL n.i MINUTE
           FROM ${numbers(count)}`,
        [id],
      );
    await products(store, 20000);
    await products(other, 2000);
    // Own items filed in a collection, and items the other store shares.
    await run(
      `INSERT INTO store_listings (store_business_id, source_business_id, product_id)
       SELECT business_id, business_id, id FROM products WHERE business_id = ? AND id % 20 = 0`,
      [store],
    );
    await run(
      `INSERT INTO store_listings (store_business_id, source_business_id, product_id, published, slug,
         granted_by_user_id, published_at)
       SELECT ?, business_id, id, TRUE, CONCAT('shared-', slug), ?, storefront_published_at
         FROM products WHERE business_id = ? ORDER BY id LIMIT 1000`,
      [store, user, other],
    );
    const collection = await run(
      "INSERT INTO collections (business_id, slug, name, visible) VALUES (?, 'featured', 'Featured', TRUE)",
      [store],
    );
    await run(
      `INSERT INTO collection_listings (business_id, collection_id, listing_id)
       SELECT store_business_id, ?, id FROM store_listings WHERE store_business_id = ?`,
      [collection, store],
    );
    await run(
      `INSERT INTO customers (business_id, name, phone, email)
       SELECT ?, CONCAT('Customer ', n.i), CONCAT('+88017', LPAD(n.i, 8, '0')), CONCAT('c', n.i, '@example.test')
         FROM ${numbers(5000)}`,
      [store],
    );
    const account = await run(
      "INSERT INTO customer_accounts (business_id, email, password_hash, name) VALUES (?, 'shopper@example.test', 'x', 'Shopper')",
      [store],
    );
    const [[c]] = await conn.query('SELECT MIN(id) AS first FROM customers');
    const [[p]] = await conn.query('SELECT MIN(id) AS first FROM products WHERE business_id = ?', [
      store,
    ]);
    const [[s]] = await conn.query('SELECT MIN(id) AS first FROM products WHERE business_id = ?', [
      other,
    ]);
    await run(
      `INSERT INTO orders (business_id, customer_id, order_number, status, payment_status, source,
         subtotal, total, currency, created_at, customer_account_id)
       SELECT ?, ? + n.i % 5000, CONCAT('NX-', LPAD(n.i, 6, '0')),
              ELT(1 + n.i % 4, 'pending', 'confirmed', 'shipped', 'delivered'),
              ELT(1 + n.i % 2, 'cod', 'paid'), ELT(1 + n.i % 3, 'manual', 'storefront', 'external'),
              1000, 1000, 'BDT', NOW(3) - INTERVAL n.i * 8 MINUTE, IF(n.i % 200 = 0, ?, NULL)
         FROM ${numbers(60000)}`,
      [store, c.first, account],
    );
    // One own line and one line supplied by the other store in every order.
    for (const [source, first, spread] of [
      [store, p.first, 20000],
      [other, s.first, 1000],
    ]) {
      await run(
        `INSERT INTO order_items (business_id, order_id, product_id, product_name, product_sku, quantity,
           unit_price, unit_cost, line_total, source_business_id)
         SELECT o.business_id, o.id, ? + o.id % ?, 'Bench item', 'SKU', 1, 500, 250, 500, ? FROM orders o`,
        [first, spread, source],
      );
    }
    await conn.query(`ANALYZE TABLE ${TABLES.join(', ')}`);
    return { store, other, account };
  } finally {
    conn.release();
  }
}

async function ids() {
  const [rows] = await db.query('SELECT id FROM businesses ORDER BY id');
  const [[account]] = await db.query('SELECT id FROM customer_accounts');
  return { store: rows[0].id, other: rows[1].id, account: account.id };
}

const started = performance.now();
try {
  const { store, other, account } = process.argv.includes('--reuse') ? await ids() : await seed();
  console.log(`seeded in ${((performance.now() - started) / 1000).toFixed(1)} s`);

  const catalog = (query) => () =>
    storefront.listPublicProducts(db, store, { page: 1, pageSize: 24, ...query });
  const orders = (query) => () => operations.listOrders(db, store, { page: 1, ...query });
  const day = (ago) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
  const range = { from: day(30), to: day(0) };
  const cases = {
    'store: newest items': catalog({}),
    'store: page 200': catalog({ page: 200 }),
    'store: lowest price first': catalog({ sort: 'price_asc' }),
    'store: category': catalog({ category: 'Category 3' }),
    'store: collection': catalog({ collection: 'featured' }),
    'store: search': catalog({ search: 'perfume' }),
    'store: categories menu': () => storefront.listPublicCategories(db, store),
    'store: one shared item': () => storefront.findPublicProduct(db, store, 'shared-item-500'),
    'store: AI item lookup': () =>
      storefront.listAssistantProducts(db, store, { limit: 8, search: 'perfume' }),
    'account: my orders': () =>
      checkout.listAccountOrders(db, store, account, { page: 1, pageSize: 20 }),
    'admin: orders': orders({}),
    'admin: orders, search': orders({ search: 'Customer 42' }),
    'admin: orders, status': orders({ status: 'pending' }),
    'admin: orders, category': orders({ category: 'Category 3' }),
    'admin: order filters': () => operations.orderFilterValues(db, store),
    'admin: products, search': () => operations.listProducts(db, store, { search: 'saree' }),
    'admin: stock alerts': () => operations.inventoryAlerts(db, store),
    'admin: order outcomes, 30 days': () => operations.orderOutcomes(db, store, range),
    'admin: shared lines to pack': () =>
      operations.listSuppliedLines(db, other, { state: 'open', page: 1, pageSize: 20 }),
  };
  const report = [];
  for (const [name, run] of Object.entries(cases)) {
    await run();
    const times = [];
    for (let i = 0; i < RUNS; i += 1) {
      const start = performance.now();
      await run();
      times.push(performance.now() - start);
      if (i >= 2 && times[i] > 1000) break; // Slow enough to report; do not repeat it 15 times.
    }
    times.sort((a, b) => a - b);
    report.push({
      query: name,
      'median ms': Number(times[Math.floor(times.length / 2)].toFixed(1)),
      'slowest ms': Number(times.at(-1).toFixed(1)),
    });
  }
  console.table(report);
} finally {
  if (!keep && !process.argv.includes('--reuse')) {
    for (const table of TABLES) await db.query(`DELETE FROM ${table}`);
  }
  await db.end();
}
