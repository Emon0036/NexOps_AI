/**
 * Queues changes to one account's cart and wishlist. Two tabs, or two quick changes, saving at the
 * same time would otherwise deadlock on the delete-then-insert below.
 */
export async function lockShopping(conn, businessId, accountId) {
  await conn.execute('SELECT id FROM customer_accounts WHERE business_id=? AND id=? FOR UPDATE', [
    businessId,
    accountId,
  ]);
}

export async function replaceCart(db, businessId, accountId, lines) {
  await db.execute('DELETE FROM customer_carts WHERE business_id=? AND account_id=?', [
    businessId,
    accountId,
  ]);
  for (const line of lines) {
    await db.execute(
      `INSERT INTO customer_carts (business_id, account_id, product_slug, quantity)
       VALUES (?,?,?,?)`,
      [businessId, accountId, line.slug, line.qty],
    );
  }
}

export async function replaceWishlist(db, businessId, accountId, slugs) {
  await db.execute('DELETE FROM customer_wishlists WHERE business_id=? AND account_id=?', [
    businessId,
    accountId,
  ]);
  for (const slug of [...new Set(slugs)]) {
    await db.execute(
      `INSERT INTO customer_wishlists (business_id, account_id, product_slug)
       VALUES (?,?,?)`,
      [businessId, accountId, slug],
    );
  }
}

export async function mergeCart(db, businessId, accountId, lines) {
  for (const line of lines) {
    await db.execute(
      `INSERT INTO customer_carts (business_id, account_id, product_slug, quantity)
       VALUES (?,?,?,?)
       ON CONFLICT (business_id, account_id, product_slug)
       DO UPDATE SET quantity = LEAST(customer_carts.quantity + EXCLUDED.quantity, 10),
                     updated_at = clock_timestamp()`,
      [businessId, accountId, line.slug, line.qty],
    );
  }
}

export async function mergeWishlist(db, businessId, accountId, slugs) {
  for (const slug of [...new Set(slugs)]) {
    await db.execute(
      `INSERT INTO customer_wishlists (business_id, account_id, product_slug)
       VALUES (?,?,?) ON CONFLICT (business_id, account_id, product_slug) DO NOTHING`,
      [businessId, accountId, slug],
    );
  }
}

export async function listShopping(db, businessId, accountId) {
  const [cart] = await db.execute(
    `SELECT product_slug, quantity FROM customer_carts
      WHERE business_id=? AND account_id=? ORDER BY updated_at DESC, product_slug`,
    [businessId, accountId],
  );
  const [wishlist] = await db.execute(
    `SELECT product_slug FROM customer_wishlists
      WHERE business_id=? AND account_id=? ORDER BY updated_at DESC, product_slug`,
    [businessId, accountId],
  );
  return {
    cart: cart.map((line) => ({ slug: line.product_slug, qty: Number(line.quantity) })),
    wishlist: wishlist.map((line) => line.product_slug),
  };
}
