import { z } from 'zod';
import { createHmac } from 'node:crypto';
import { AppError } from '../../shared/errors.js';
import { safeEqual, hashToken } from '../../shared/security/tokens.js';
import { cents, decimal, hashRequest } from '../operations/orderPlacement.js';

export const remoteId = z.string().regex(/^[A-Za-z0-9_.-]{1,80}$/);
export const sku = z.string().trim().min(1).max(80);
const money = z
  .string()
  .regex(/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/)
  .transform((x) => decimal(cents(x)));
const qty = z.number().int().min(1).max(100000);
const wcId = z.number().int().positive().safe();
const item = z.strictObject({
  id: remoteId,
  sku,
  quantity: qty,
  unitPrice: money,
  variantId: remoteId.optional(),
});
/** One remote thing that can be sold: a product, or one variant of it. */
export const itemKey = ({ id, variantId = '' }) => id + ':' + variantId;
const shipping = z.strictObject({
  name: z.string().trim().min(1).max(160),
  phone: z.string().max(32).optional(),
  address: z.string().max(300).optional(),
  city: z.string().max(80).optional(),
});
const order = z.strictObject({
  id: remoteId,
  updatedAt: z.iso.datetime(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  status: z.enum([
    'pending',
    'on-hold',
    'processing',
    'completed',
    'cancelled',
    'failed',
    'refunded',
  ]),
  items: z.array(item).min(1).max(50),
  discount: money,
  deliveryFee: money,
  total: money,
  shipping: shipping.optional(),
});
const wooOrder = z.object({
  id: wcId,
  date_modified_gmt: z.string(),
  currency: z.string(),
  status: z.string(),
  total: money,
  shipping_total: money,
  discount_total: money,
  total_tax: money,
  fee_lines: z.array(z.unknown()).max(0),
  line_items: z
    .array(
      z.object({
        product_id: wcId,
        variation_id: z.number().int().min(0).safe().optional(),
        sku,
        quantity: qty,
        subtotal: money,
        total: money,
      }),
    )
    .min(1)
    .max(50),
  shipping: z
    .object({
      first_name: z.string(),
      last_name: z.string(),
      address_1: z.string(),
      address_2: z.string(),
      city: z.string(),
      phone: z.string().optional(),
    })
    .optional(),
  billing: z.object({ phone: z.string().optional() }).optional(),
});
export const wooProduct = z
  .object({
    id: wcId,
    name: z.string().trim().min(1).max(160),
    type: z.literal('simple'),
    sku,
    price: money,
  })
  .transform((p) => ({ id: String(p.id), sku: p.sku, name: p.name, price: p.price }));
const wooParent = z.object({
  id: wcId,
  name: z.string().trim().min(1),
  type: z.literal('variable'),
});
const wooVariation = z.object({
  id: wcId,
  sku,
  price: money,
  attributes: z.array(z.object({ option: z.string().trim().min(1).max(80) })).max(10),
});
/** A product with variants cannot be sold itself; its variants are listed separately. */
export function wooFamily(raw) {
  const parsed = wooParent.safeParse(raw);
  return parsed.success ? { id: String(parsed.data.id), name: parsed.data.name } : null;
}
export function wooVariant(raw, family) {
  const parsed = wooVariation.safeParse(raw);
  if (!parsed.success || !family) return null;
  const { id, sku: code, price, attributes } = parsed.data;
  const options = attributes.map((a) => a.option).join(' / ');
  return {
    id: family.id,
    variantId: String(id),
    sku: code,
    name: (family.name + (options ? ' - ' + options : '')).slice(0, 160),
    price,
  };
}
const invalid = () =>
  new AppError(
    422,
    'INVALID_SNAPSHOT',
    'Unsupported order or inconsistent totals. Check currency, fees, line amounts and quantities.',
  );
function normalizeWoo(data) {
  const row = wooOrder.parse(data);
  if (cents(row.total_tax) !== 0n) throw invalid();
  let discount = 0n;
  const items = row.line_items.map((line) => {
    const sub = cents(line.subtotal);
    if (sub % BigInt(line.quantity) || cents(line.total) > sub) throw invalid();
    discount += sub - cents(line.total);
    return {
      id: String(line.product_id),
      sku: line.sku,
      quantity: line.quantity,
      unitPrice: decimal(sub / BigInt(line.quantity)),
      ...(line.variation_id ? { variantId: String(line.variation_id) } : {}),
    };
  });
  if (discount !== cents(row.discount_total)) throw invalid();
  const s = row.shipping;
  const name = s && [s.first_name, s.last_name].join(' ').trim();
  return {
    id: String(row.id),
    updatedAt: row.date_modified_gmt + 'Z',
    status: row.status,
    currency: row.currency,
    discount: row.discount_total,
    deliveryFee: row.shipping_total,
    total: row.total,
    items,
    ...(name
      ? {
          shipping: {
            name,
            phone: s.phone || row.billing?.phone,
            address: [s.address_1, s.address_2].filter(Boolean).join(', '),
            city: s.city,
          },
        }
      : {}),
  };
}
export function normalize(provider, data) {
  try {
    const value = order.parse(provider === 'woo' ? normalizeWoo(data) : data);
    const time = Date.parse(value.updatedAt);
    if (time > Date.now() + 300000 || time < Date.UTC(2000, 0, 1) || !Number.isFinite(time))
      throw invalid();
    value.updatedAt = new Date(time).toISOString();
    value.items.sort((a, b) => (itemKey(a) < itemKey(b) ? -1 : itemKey(a) > itemKey(b) ? 1 : 0));
    if (new Set(value.items.map(itemKey)).size !== value.items.length) throw invalid();
    const sub = value.items.reduce((n, i) => n + cents(i.unitPrice) * BigInt(i.quantity), 0n);
    if (
      sub > 999999999999n ||
      cents(value.discount) > sub ||
      sub - cents(value.discount) + cents(value.deliveryFee) !== cents(value.total)
    )
      throw invalid();
    return value;
  } catch {
    throw invalid();
  }
}
export function snapshotHash({ currency, items, discount, deliveryFee, total, shipping }) {
  return hashRequest({ currency, items, discount, deliveryFee, total, shipping });
}
export function authenticated(req, connection, credentials) {
  if (connection.provider === 'woo') {
    const mac = createHmac('sha256', credentials.webhook).update(req.body).digest('base64');
    return safeEqual(mac, req.get('X-WC-Webhook-Signature') || '');
  }
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.get('authorization') || '')?.[1];
  const ts = req.get('X-NexOps-Timestamp') || '';
  if (
    !token ||
    !/^\d{10}$/.test(ts) ||
    Math.abs(Date.now() / 1000 - Number(ts)) > 300 ||
    !safeEqual(hashToken(token).toString('hex'), connection.key_hash.toString('hex'))
  )
    return false;
  const mac = createHmac('sha256', token)
    .update(ts + '.')
    .update(req.body)
    .digest('hex');
  return safeEqual(mac, req.get('X-NexOps-Signature') || '');
}
