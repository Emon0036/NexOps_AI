import { AppError } from '../../shared/errors.js';
import { hashToken } from '../../shared/security/tokens.js';
import { publicMediaUrl } from '../media/media.service.js';
import { enqueue } from '../operations/notifications.repository.js';
import * as orders from '../operations/operations.repository.js';
import { customerRequests } from '../operations/orderRequests.service.js';
import {
  cents,
  decimal,
  hashRequest,
  mergeItems,
  placeOrder,
  replayExisting,
} from '../operations/orderPlacement.js';
import { evaluate } from '../promotions/engine.js';
import { loadOffers } from '../promotions/promotions.service.js';
import * as redemptions from '../promotions/redemptions.repository.js';
import { loadBasket, optionFee, pricingLines } from './basket.js';
import * as repo from './checkout.repository.js';
import { MAX_LINE_QTY } from './checkout.schemas.js';
import { parseJson } from './publicShapes.js';
import { findPublishedStore, listDeliveryOptions } from './storefront.repository.js';

/**
 * Checkout for published stores: a server-side quote, cash-on-delivery order placement through
 * the shared order path, tracking by an opaque, expiring token, and a signed-in customer's own
 * orders. Shoppers are an explicit non-member actor (no user ID); nothing here acts as the store
 * owner. Who the customer is comes only from their store session, never from the request body.
 *
 * One cart makes one order of the selling store, with one delivery fee, even when other
 * businesses of the same owner stock some of its lines.
 */

const storeNotFound = () => new AppError(404, 'STORE_NOT_FOUND', 'This store is not available.');
const signInRequired = () =>
  new AppError(401, 'SIGN_IN_REQUIRED', 'This store takes orders from signed-in customers only.');
const RETRYABLE = new Set([
  'QUOTE_CHANGED',
  'INSUFFICIENT_STOCK',
  'PRODUCT_UNAVAILABLE',
  'DELIVERY_OPTION_CHANGED',
]);
const MESSAGES = {
  QUOTE_CHANGED: 'Prices or delivery changed. Check the new total and place the order again.',
  INSUFFICIENT_STOCK: 'Some items have less stock than you asked for. Update your cart.',
  PRODUCT_UNAVAILABLE: 'Some items are no longer available. Remove them to continue.',
  DELIVERY_OPTION_CHANGED: 'Delivery options changed. Choose one again.',
  PAYMENT_UNAVAILABLE: 'This store is not taking orders right now. Contact the store to order.',
};

async function requireStore(db, slug) {
  const store = await findPublishedStore(db, slug);
  if (!store) throw storeNotFound();
  return store;
}

function quoteLine({ slug, quantity, product }) {
  if (!product) return { slug, quantity, status: 'unavailable' };
  const base = {
    slug,
    name: product.name,
    options: product.options,
    quantity,
    unitPrice: decimal(product.unitCents),
    image: product.storageKey ? { url: publicMediaUrl(product.storageKey) } : null,
  };
  if (product.stock === 0) return { ...base, status: 'sold_out' };
  // Only when short: how many can be bought, capped at the cart limit (never the exact stock
  // beyond that).
  if (quantity > product.stock)
    return { ...base, status: 'insufficient', maxQty: Math.min(product.stock, MAX_LINE_QTY) };
  return {
    ...base,
    status: 'ok',
    lineTotal: decimal(product.unitCents * BigInt(quantity)),
  };
}

/**
 * @param {{ accountId: string } | null} customer The signed-in shopper, if any.
 */
export async function quoteCart(db, slug, { items, deliveryOptionId, code = null }, customer) {
  const store = await requireStore(db, slug);
  const accountId = customer?.accountId ?? null;
  const [basket, options, offers] = await Promise.all([
    loadBasket(db, store.business_id, items),
    listDeliveryOptions(db, store.business_id),
    loadOffers(db, store.business_id, { code, accountId }),
  ]);
  const lines = basket.map(quoteLine);
  const buyable = pricingLines(basket.filter((_, i) => lines[i].status === 'ok'));
  const subtotal = buyable.reduce((sum, l) => sum + l.unitCents * BigInt(l.quantity), 0n);
  const option = deliveryOptionId ? options.find((o) => String(o.id) === deliveryOptionId) : null;
  const result = evaluate({
    ...offers,
    lines: buyable,
    deliveryFeeCents: option ? optionFee(option, store.free_delivery_min, subtotal) : 0n,
    code,
    now: new Date(),
  });
  return {
    quote: {
      lines,
      subtotal: decimal(result.subtotal),
      discount: decimal(result.discount),
      offers: result.applied.map((a) => ({ name: a.name, code: a.code, amount: decimal(a.off) })),
      coupon: result.coupon,
      deliveryOptionId: option ? String(option.id) : null,
      deliveryFee: option ? decimal(result.deliveryFee) : null,
      total: decimal(result.total),
      currency: store.currency,
      ready: Boolean(option) && lines.every((l) => l.status === 'ok'),
      signInRequired: !store.guest_checkout && !accountId,
      deliveryOptions: options.map((o) => ({
        id: String(o.id),
        kind: o.kind,
        label: o.label,
        // What this basket would pay for the option, before any delivery offer.
        fee: decimal(optionFee(o, store.free_delivery_min, subtotal)),
        eta: o.eta,
      })),
    },
  };
}

const maskPhone = (phone) =>
  phone ? `${'•'.repeat(Math.max(phone.length - 3, 0))}${phone.slice(-3)}` : null;

/** What the holder of a tracking link may see: no full address, email or internal IDs. */
function publicOrder(row, items, { events = [], promotions = [] } = {}) {
  return {
    orderNumber: row.order_number,
    status: row.status,
    paymentMethod: row.payment_method,
    paymentStatus: row.payment_status,
    // Typed by staff; NexOps has no courier integration.
    delivery: {
      kind: row.delivery_kind ?? null,
      courier: row.courier_name ?? null,
      trackingCode: row.tracking_code ?? null,
    },
    // Status changes only: no staff names or internal notes.
    timeline: events.map((e) => ({ status: e.to_value, at: e.created_at.toISOString() })),
    placedAt: row.created_at.toISOString(),
    items: items.map((i) => ({
      name: i.product_name,
      options: parseJson(i.variant_options),
      quantity: Number(i.quantity),
      returnedQuantity: Number(i.returned_quantity),
      unitPrice: i.unit_price,
      lineTotal: i.line_total,
    })),
    subtotal: row.subtotal,
    discount: row.discount,
    offers: promotions.map((p) => ({ name: p.name, code: p.code, amount: p.amount })),
    deliveryFee: row.delivery_fee,
    total: row.total,
    // What the store recorded as given back; NexOps does not move money.
    refunded: row.refunded_amount,
    currency: row.currency,
    deliveryLabel: row.delivery_label,
    shipTo: {
      name: row.shipping_name,
      city: row.shipping_city,
      area: row.shipping_area,
      phone: maskPhone(row.shipping_phone),
    },
  };
}

async function orderParts(db, row) {
  const key = [String(row.business_id), String(row.id)];
  const [items, events, promotions] = await Promise.all([
    orders.listOrderItems(db, ...key),
    orders.listPublicOrderEvents(db, ...key),
    redemptions.listForOrder(db, ...key),
  ]);
  return [items, { events, promotions }];
}

/**
 * Places a cash-on-delivery order. Everything the shopper sent except quantities, contact and
 * address is only a claim: store, products, grants, prices, stock, offers and delivery fee are
 * re-read under lock, and `expectedTotal` must match the server's total.
 * @param {{ requestId?: string, trackingTtlDays: number,
 *   customer: null | { accountId: string, account: { email: string } } }} ctx
 * @returns {Promise<{ status: 200 | 201, body: object, placed: null | { businessId: string,
 *   orderId: string, suppliers: string[] } }>} `placed` is null for a replay.
 */
export async function placeStoreOrder(db, slug, input, { requestId, trackingTtlDays, customer }) {
  const store = await requireStore(db, slug);
  const businessId = String(store.business_id);
  const accountId = customer?.accountId ?? null;
  if (!store.guest_checkout && !accountId) throw signInRequired();
  if (!store.cod_enabled)
    throw new AppError(409, 'PAYMENT_UNAVAILABLE', MESSAGES.PAYMENT_UNAVAILABLE);
  const { items, contact, address, code } = input;
  // The referral is left out on purpose: it never changes what is bought.
  const requestHash = hashRequest([
    'storefront',
    slug,
    accountId,
    [...items].sort((a, b) => (a.slug < b.slug ? -1 : 1)).map((i) => [i.slug, i.quantity]),
    input.deliveryOptionId,
    code,
    [contact.name, contact.phone, contact.email],
    [address.line, address.city, address.area],
    input.note,
    String(cents(input.expectedTotal)),
  ]);

  // A retry of an order that already went through is answered first, even if the products
  // have changed since (e.g. that order bought the last unit).
  const replayed = await replayExisting(db, {
    businessId,
    requestKey: input.requestKey,
    requestHash,
    trackingTtlDays,
  });
  if (replayed) return respond(db, businessId, replayed);

  const basket = await loadBasket(db, businessId, items);
  const retryWithQuote = async (reason) => {
    const { quote } = await quoteCart(db, slug, input, customer);
    return new AppError(409, reason, MESSAGES[reason], { quote });
  };
  if (basket.some((line) => !line.product)) throw await retryWithQuote('PRODUCT_UNAVAILABLE');
  const products = new Map(basket.map(({ product }) => [product.id, product]));
  const granted = [...products.values()].filter((p) => !p.own);

  let result;
  try {
    result = await placeOrder(db, {
      businessId,
      actor: { userId: null, requestId },
      source: 'storefront',
      items: mergeItems(
        basket.map(({ product, quantity }) => ({
          productId: product.id,
          sourceBusinessId: product.sourceBusinessId,
          quantity,
        })),
      ),
      requestKey: input.requestKey,
      requestHash,
      customerAccountId: accountId,
      async beforeLock(conn) {
        const locked = await repo.lockPublishedStore(conn, slug);
        if (!locked || String(locked.business_id) !== businessId) throw storeNotFound();
        if (!locked.guest_checkout && !accountId) throw signInRequired();
        if (!locked.cod_enabled)
          throw new AppError(409, 'PAYMENT_UNAVAILABLE', MESSAGES.PAYMENT_UNAVAILABLE);
        const option = await repo.lockDeliveryOption(conn, businessId, input.deliveryOptionId);
        if (!option)
          throw new AppError(409, 'DELIVERY_OPTION_CHANGED', MESSAGES.DELIVERY_OPTION_CHANGED);
        const grants = await repo.lockGrants(
          conn,
          businessId,
          granted.map((p) => p.listingId),
        );
        return {
          option,
          deliveryLabel: option.label,
          deliveryKind: option.kind,
          freeDeliveryMin: locked.free_delivery_min,
          grants: new Map(
            grants.map((g) => [
              `${g.source_business_id}:${g.product_id}`,
              { listingId: String(g.id) },
            ]),
          ),
          offers: await loadOffers(conn, businessId, { code, accountId, lock: true }),
          referral: input.ref ? await repo.findReferral(conn, businessId, input.ref) : null,
        };
      },
      async resolveCustomer(conn) {
        // A returning buyer (same account, or same phone) is linked to their customer record. The
        // record is for staff only: it is never modified or shown here, and it never decides who
        // sees an order (customer_account_id does). The order keeps its own shipping snapshot.
        const existing =
          (accountId && (await repo.lockCustomerOfAccount(conn, businessId, accountId))) ||
          (await repo.lockCustomerByPhone(conn, businessId, contact.phone));
        if (existing) return String(existing.id);
        return orders.insertCustomer(conn, businessId, {
          name: contact.name,
          phone: contact.phone,
          email: contact.email,
          city: address.city,
          area: address.area,
        });
      },
      authorizeSource: (sourceBusinessId, productId, ctx) =>
        ctx.grants.get(`${sourceBusinessId}:${productId}`) ?? null,
      // A granted SKU is shown by its listing; its own business may keep it off its own store.
      checkProduct: (row, { foreign }) =>
        row.status === 'active' && (foreign || Boolean(row.storefront_visible)),
      price({ lines, subtotal, context }) {
        return evaluate({
          ...context.offers,
          lines: lines.map((line) => {
            const product = products.get(line.productId);
            return {
              key: line.productId,
              productId: product.own ? product.id : null,
              listingId: product.listingId,
              category: line.category,
              collectionIds: product.collectionIds,
              unitCents: cents(line.unitPrice),
              quantity: line.quantity,
            };
          }),
          deliveryFeeCents: optionFee(context.option, context.freeDeliveryMin, subtotal),
          code,
          now: new Date(),
        });
      },
      async afterInsert(conn, { orderId, priced }) {
        await redemptions.insert(conn, {
          businessId,
          orderId,
          accountId,
          applied: priced.applied.map((a) => ({ ...a, amount: decimal(a.off) })),
        });
        await enqueue(conn, businessId, orderId, 'placed');
      },
      expectedTotal: cents(input.expectedTotal),
      paymentMethod: 'COD',
      shipping: {
        name: contact.name,
        phone: contact.phone,
        email: contact.email ?? customer?.account.email ?? null,
        address: address.line,
        city: address.city,
        area: address.area,
      },
      customerNote: input.note,
      trackingTtlDays,
    });
  } catch (error) {
    if (RETRYABLE.has(error?.code)) throw await retryWithQuote(error.code);
    // The account was deleted (in another tab) while this order was being placed.
    if (accountId && error?.code === 'ER_NO_REFERENCED_ROW_2') throw signInRequired();
    throw error;
  }

  return {
    ...(await respond(db, businessId, result)),
    placed: result.replayed
      ? null
      : {
          businessId,
          orderId: result.orderId,
          suppliers: [...new Set(granted.map((p) => p.sourceBusinessId))],
        },
  };
}

async function respond(db, businessId, result) {
  const row = await orders.findOrder(db, businessId, result.orderId);
  return {
    status: result.replayed ? 200 : 201,
    body: {
      order: publicOrder(row, ...(await orderParts(db, row))),
      tracking: {
        token: result.tracking.token,
        expiresAt: result.tracking.expiresAt.toISOString(),
      },
    },
    placed: null,
  };
}

export async function trackOrder(db, slug, token) {
  const row = await repo.findTrackedOrder(db, slug, hashToken(token).toString('hex'));
  // Unknown, expired and other stores' tokens all look the same.
  if (!row) {
    throw new AppError(
      404,
      'TRACKING_NOT_FOUND',
      "We couldn't find an order for this link. It may have expired.",
    );
  }
  return { order: publicOrder(row, ...(await orderParts(db, row))) };
}

// --- A signed-in customer's own orders --------------------------------------------------------

export async function listAccountOrders(db, store, customer, query) {
  const { rows, total } = await repo.listAccountOrders(
    db,
    store.businessId,
    customer.accountId,
    query,
  );
  return {
    store: { name: store.name, open: store.open },
    items: rows.map((r) => ({
      orderNumber: r.order_number,
      status: r.status,
      paymentStatus: r.payment_status,
      total: r.total,
      currency: r.currency,
      units: Number(r.units ?? 0),
      placedAt: r.created_at.toISOString(),
    })),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function getAccountOrder(db, store, customer, orderNumber) {
  const row = await repo.findAccountOrder(db, store.businessId, customer.accountId, orderNumber);
  // Someone else's order and one that does not exist look the same.
  if (!row) throw new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');
  const [items, parts] = await orderParts(db, row);
  const order = publicOrder(row, items, parts);
  return {
    store: { name: store.name, open: store.open },
    order: {
      ...order,
      // The line ids let the customer say which items they want to return.
      items: order.items.map((item, i) => ({ ...item, id: String(items[i].id) })),
      paidAt: row.paid_at ? row.paid_at.toISOString() : null,
      ...(await customerRequests(db, row, items)),
      shipTo: {
        name: row.shipping_name,
        phone: row.shipping_phone,
        email: row.shipping_email,
        address: row.shipping_address,
        city: row.shipping_city,
        area: row.shipping_area,
      },
      note: row.customer_note,
    },
  };
}

/**
 * What of an earlier order the store sells now, for a fresh cart. Nothing from the old order is
 * trusted: only today's addresses and quantities come back, and the cart asks for its own quote.
 */
export async function reorder(db, store, customer, orderNumber) {
  const row = await repo.findAccountOrder(db, store.businessId, customer.accountId, orderNumber);
  if (!row) throw new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');
  const lines = await repo.currentSlugs(db, store.businessId, String(row.id));
  const basket = await loadBasket(
    db,
    store.businessId,
    lines
      .filter((l) => l.slug)
      .map((l) => ({ slug: l.slug, quantity: Math.min(Number(l.quantity), MAX_LINE_QTY) })),
  );
  const bySlug = new Map(basket.map((line) => [line.slug, line]));
  return {
    items: lines.map((l) => {
      const line = bySlug.get(l.slug);
      // A changed address could now belong to a different product.
      const same = line?.product && line.product.id === String(l.product_id);
      const available = same ? Math.min(line.quantity, line.product.stock) : 0;
      return {
        name: l.product_name,
        slug: available ? l.slug : null,
        quantity: available,
        ordered: Number(l.quantity),
      };
    }),
  };
}
