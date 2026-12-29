import { withTransaction } from '../../db/pool.js';
import * as repo from './shopping.repository.js';

/** Shopping state is account- and store-scoped. Prices and stock are never stored. */
export async function getShopping(db, store, customer) {
  return repo.listShopping(db, store.businessId, customer.accountId);
}

/** Merge the guest browser state once after login; duplicate SKUs become one line. */
export async function mergeShopping(db, store, customer, input) {
  await withTransaction(db, async (conn) => {
    await repo.lockShopping(conn, store.businessId, customer.accountId);
    await repo.mergeCart(conn, store.businessId, customer.accountId, input.cart);
    await repo.mergeWishlist(conn, store.businessId, customer.accountId, input.wishlist);
  });
  return repo.listShopping(db, store.businessId, customer.accountId);
}

export async function replaceShopping(db, store, customer, input) {
  await withTransaction(db, async (conn) => {
    await repo.lockShopping(conn, store.businessId, customer.accountId);
    await repo.replaceCart(conn, store.businessId, customer.accountId, input.cart);
    await repo.replaceWishlist(conn, store.businessId, customer.accountId, input.wishlist);
  });
  return repo.listShopping(db, store.businessId, customer.accountId);
}
