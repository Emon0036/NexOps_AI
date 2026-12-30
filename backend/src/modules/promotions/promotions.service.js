import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../shared/errors.js';
import { insertAuditLog } from '../audit/audit.repository.js';
import { cents, decimal } from '../operations/orderPlacement.js';
import { loadBasket, optionFee, pricingLines } from '../storefront/basket.js';
import { findStoreForPreview, listDeliveryOptions } from '../storefront/storefront.repository.js';
import { evaluate, utcToZoned, zonedToUtc } from './engine.js';
import * as redemptions from './redemptions.repository.js';

/**
 * Merchant promotions (Commerce 2.2 E02B, redeemed since E03). An active campaign is applied by
 * the server to every quote and again, under lock, when the order is placed; its use is recorded
 * in the order's transaction (redemptions.repository.js).
 */
const MAX_PROMOTIONS = 100;

const notFound = () => new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');
const invalid = (path, message) =>
  new AppError(400, 'VALIDATION_FAILED', message, {
    issues: [{ location: 'body', path, message }],
  });

const money = (value) => (value === null ? null : decimal(cents(value)));

async function targetsFor(db, businessId) {
  const [rows] = await db.execute(
    `SELECT promotion_id, target_type AS type, target_key AS "key" FROM promotion_targets
      WHERE business_id = ? ORDER BY promotion_id, target_type, target_key`,
    [businessId],
  );
  const map = new Map();
  for (const row of rows) {
    const id = String(row.promotion_id);
    if (!map.has(id)) map.set(id, []);
    map.get(id).push({ type: row.type, key: row.key });
  }
  return map;
}

async function loadRows(db, businessId) {
  const [rows] = await db.execute(
    'SELECT * FROM promotions WHERE business_id = ? ORDER BY priority, id LIMIT ?',
    [businessId, String(MAX_PROMOTIONS)],
  );
  const targets = await targetsFor(db, businessId);
  return rows.map((row) => ({ row, targets: targets.get(String(row.id)) ?? [] }));
}

/**
 * The active promotions that could apply to a basket with this code, and how often each was used.
 * With `lock` (order placement) the promotions are locked in ID order until the transaction ends:
 * they cannot be edited or paused half-way, and checkouts that share a limited offer take turns.
 */
export async function loadOffers(db, businessId, { code, accountId, lock = false }) {
  const ids = await redemptions.candidateIds(db, businessId, code);
  if (!ids.length) return { promotions: [], usage: new Map() };
  const [rows] = await db.query(
    `SELECT * FROM promotions WHERE business_id = ? AND id IN (?) AND status = 'active'
      ORDER BY id${lock ? ' FOR UPDATE' : ''}`,
    [businessId, ids],
  );
  const targets = await targetsFor(db, businessId);
  const limited = rows.filter((r) => r.usage_limit !== null || r.per_customer_limit !== null);
  return {
    promotions: rows.map((row) => engineShape({ row, targets: targets.get(String(row.id)) ?? [] })),
    usage: await redemptions.usage(
      db,
      businessId,
      limited.map((r) => String(r.id)),
      accountId,
      { lock },
    ),
  };
}

function adminShape({ row, targets }, now = new Date()) {
  const zone = row.time_zone;
  const local = (date) => (date ? utcToZoned(new Date(date), zone) : null);
  return {
    id: String(row.id),
    name: row.name,
    code: row.code,
    kind: row.kind,
    amount: money(row.amount),
    percent: row.percent,
    maxDiscount: money(row.max_discount),
    minSpend: money(row.min_spend),
    scope: row.scope,
    targets,
    startsAt: local(row.starts_at),
    endsAt: local(row.ends_at),
    timeZone: zone,
    usageLimit: row.usage_limit,
    perCustomerLimit: row.per_customer_limit,
    stackable: Boolean(row.stackable),
    priority: row.priority,
    status: row.status,
    expired: Boolean(row.ends_at && new Date(row.ends_at) <= now),
  };
}

export const engineShape = ({ row, targets }) => ({
  id: String(row.id),
  name: row.name,
  code: row.code,
  kind: row.kind,
  amountCents: row.amount === null ? null : cents(row.amount),
  percentBps: row.percent === null ? null : cents(row.percent),
  maxDiscountCents: row.max_discount === null ? null : cents(row.max_discount),
  minSpendCents: row.min_spend === null ? null : cents(row.min_spend),
  scope: row.scope,
  targets,
  startsAt: row.starts_at ? new Date(row.starts_at) : null,
  endsAt: row.ends_at ? new Date(row.ends_at) : null,
  usageLimit: row.usage_limit,
  perCustomerLimit: row.per_customer_limit,
  stackable: Boolean(row.stackable),
  priority: row.priority,
});

/**
 * Offers any shopper gets right now without a code or an account, for the store's sale block.
 * Codes stay private: the merchant decides where to share them.
 */
export async function runningOffers(db, businessId, now = new Date()) {
  const { promotions, usage } = await loadOffers(db, businessId, { code: null, accountId: null });
  return promotions
    .filter((p) => (!p.startsAt || p.startsAt <= now) && (!p.endsAt || p.endsAt > now))
    .filter((p) => p.perCustomerLimit === null)
    .filter((p) => p.usageLimit === null || usage.get(p.id).total < p.usageLimit)
    .sort((a, b) => a.priority - b.priority)
    .map((p) => ({
      name: p.name,
      kind: p.kind,
      percent: p.percentBps === null ? null : decimal(p.percentBps),
      amount: p.amountCents === null ? null : decimal(p.amountCents),
      minSpend: p.minSpendCents === null ? null : decimal(p.minSpendCents),
      everything: p.scope === 'store',
      endsAt: p.endsAt?.toISOString() ?? null,
    }));
}

async function currencyOf(db, businessId) {
  const [[row]] = await db.execute('SELECT currency FROM businesses WHERE id = ?', [businessId]);
  return row.currency;
}

/** How many orders used each promotion (cancelled orders give their use back). */
async function usesByPromotion(db, businessId) {
  const [rows] = await db.execute(
    `SELECT promotion_id, COUNT(*) AS uses FROM promotion_redemptions
      WHERE business_id = ? AND released_at IS NULL GROUP BY promotion_id`,
    [businessId],
  );
  return Object.fromEntries(rows.map((r) => [String(r.promotion_id), Number(r.uses)]));
}

export async function listPromotions(db, m) {
  return {
    promotions: (await loadRows(db, m.businessId)).map((p) => adminShape(p)),
    // One settlement currency per store; amounts are never converted.
    currency: await currencyOf(db, m.businessId),
    uses: await usesByPromotion(db, m.businessId),
  };
}

/** Every selected item must belong to this store; a foreign id looks like a missing one. */
async function assertTargets(conn, businessId, targets) {
  const sql = {
    product: 'SELECT 1 FROM products WHERE business_id = ? AND id = ?',
    listing: 'SELECT 1 FROM store_listings WHERE store_business_id = ? AND id = ?',
    collection: 'SELECT 1 FROM collections WHERE business_id = ? AND id = ?',
  };
  for (const target of targets) {
    if (!sql[target.type]) continue;
    const [rows] = await conn.execute(sql[target.type], [businessId, target.key]);
    if (!rows.length) throw invalid('targets', 'One of the selected items no longer exists.');
  }
}

function columns(input) {
  const instant = (path, local) => {
    if (!local) return null;
    const date = zonedToUtc(local, input.timeZone);
    if (!date) throw invalid(path, 'That time does not exist in this time zone.');
    return date;
  };
  return {
    name: input.name,
    code: input.code,
    kind: input.kind,
    amount: input.amount,
    percent: input.percent,
    max_discount: input.maxDiscount,
    min_spend: input.minSpend,
    scope: input.scope,
    starts_at: instant('startsAt', input.startsAt),
    ends_at: instant('endsAt', input.endsAt),
    time_zone: input.timeZone,
    usage_limit: input.usageLimit,
    per_customer_limit: input.perCustomerLimit,
    stackable: input.stackable,
    priority: input.priority,
  };
}

const audit = (conn, m, actor, action, id, metadata = {}) =>
  insertAuditLog(conn, {
    action,
    resourceType: 'promotion',
    resourceId: id,
    businessId: m.businessId,
    actorUserId: actor.userId,
    requestId: actor.requestId,
    metadata,
  });

/** Creates, or replaces when `id` is given. Editing never changes the status. */
export async function savePromotion(db, m, actor, input, id = null) {
  const values = columns(input);
  const names = Object.keys(values);
  try {
    await withTransaction(db, async (conn) => {
      let promotionId = id;
      if (id) {
        const [result] = await conn.execute(
          `UPDATE promotions SET ${names.map((n) => `${n} = ?`).join(', ')}
            WHERE business_id = ? AND id = ?`,
          [...Object.values(values), m.businessId, id],
        );
        if (!result.affectedRows) throw notFound();
        await conn.execute(
          'DELETE FROM promotion_targets WHERE business_id = ? AND promotion_id = ?',
          [m.businessId, id],
        );
      } else {
        const [[{ total }]] = await conn.execute(
          'SELECT COUNT(*) AS total FROM promotions WHERE business_id = ?',
          [m.businessId],
        );
        if (Number(total) >= MAX_PROMOTIONS)
          throw new AppError(409, 'LIMIT_REACHED', 'Archive or delete a promotion first.');
        const [result] = await conn.execute(
          `INSERT INTO promotions (business_id, ${names.join(', ')})
           VALUES (?, ${names.map(() => '?').join(', ')}) RETURNING id`,
          [m.businessId, ...Object.values(values)],
        );
        promotionId = String(result.insertId);
      }
      await assertTargets(conn, m.businessId, input.targets);
      const unique = new Map(input.targets.map((t) => [`${t.type}:${t.key}`, t]));
      for (const target of unique.values()) {
        await conn.execute(
          `INSERT INTO promotion_targets (promotion_id, business_id, target_type, target_key)
           VALUES (?, ?, ?, ?)`,
          [promotionId, m.businessId, target.type, target.key],
        );
      }
      await audit(conn, m, actor, id ? 'promotion.updated' : 'promotion.created', promotionId, {
        kind: input.kind,
      });
    });
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY') throw invalid('code', 'This code is already used.');
    throw error;
  }
  return listPromotions(db, m);
}

export async function setPromotionStatus(db, m, actor, id, status) {
  await withTransaction(db, async (conn) => {
    const [result] = await conn.execute(
      'UPDATE promotions SET status = ? WHERE business_id = ? AND id = ?',
      [status, m.businessId, id],
    );
    if (!result.affectedRows) throw notFound();
    await audit(conn, m, actor, 'promotion.status_changed', id, { status });
  });
  return listPromotions(db, m);
}

export async function deletePromotion(db, m, actor, id) {
  try {
    await withTransaction(db, async (conn) => {
      const [result] = await conn.execute(
        'DELETE FROM promotions WHERE business_id = ? AND id = ?',
        [m.businessId, id],
      );
      if (!result.affectedRows) throw notFound();
      await audit(conn, m, actor, 'promotion.deleted', id);
    });
  } catch (error) {
    if (error?.code === 'ER_ROW_IS_REFERENCED_2')
      throw new AppError(
        409,
        'PROMOTION_USED',
        'Orders used this promotion, so it stays on record. Archive it instead.',
      );
    throw error;
  }
  return listPromotions(db, m);
}

/**
 * What the saved campaigns (drafts included, archived and paused excluded) would do to a basket
 * for a customer who has not used any of them yet. Staff only. Prices come from the catalog,
 * never from the request.
 */
export async function previewQuote(db, m, input) {
  const store = await findStoreForPreview(db, m.businessId);
  if (!store) throw notFound();
  const basket = await loadBasket(db, m.businessId, input.items);
  const missing = basket.findIndex((line) => !line.product);
  if (missing !== -1)
    throw invalid(
      `items.${missing}.slug`,
      `${basket[missing].slug} is not a product shoppers can see.`,
    );
  const lines = pricingLines(basket);
  const options = await listDeliveryOptions(db, m.businessId);
  const option = input.deliveryOptionId
    ? options.find((o) => String(o.id) === input.deliveryOptionId)
    : options[0];
  if (input.deliveryOptionId && !option) throw notFound();
  const subtotal = lines.reduce((sum, l) => sum + l.unitCents * BigInt(l.quantity), 0n);
  const fee = option ? optionFee(option, store.free_delivery_min, subtotal) : 0n;
  const now = input.at ? zonedToUtc(input.at, input.timeZone) : new Date();
  if (!now) throw invalid('at', 'That time does not exist in this time zone.');

  const rows = (await loadRows(db, m.businessId)).filter(
    (p) => p.row.status === 'draft' || p.row.status === 'active',
  );
  const result = evaluate({
    lines,
    deliveryFeeCents: fee,
    promotions: rows.map(engineShape),
    code: input.code ?? null,
    now,
  });
  return {
    currency: store.currency,
    lines: lines.map((line, i) => {
      const total = line.unitCents * BigInt(line.quantity);
      return {
        slug: line.key,
        name: line.name,
        quantity: line.quantity,
        unitPrice: decimal(line.unitCents),
        lineTotal: decimal(total),
        discount: decimal(result.lineDiscounts[i]),
      };
    }),
    subtotal: decimal(result.subtotal),
    discount: decimal(result.discount),
    deliveryLabel: option?.label ?? null,
    deliveryFee: decimal(result.deliveryFee),
    total: decimal(result.total),
    applied: result.applied.map(({ off, ...a }) => ({ ...a, amount: decimal(off) })),
    coupon: result.coupon,
  };
}
