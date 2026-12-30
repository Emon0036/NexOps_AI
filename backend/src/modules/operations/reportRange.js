import { containsPattern } from '../../shared/sql.js';
// No tenant timezone setting yet. Reporting days use Bangladesh time (UTC+06).
export const eligibleOrder =
  "o.status NOT IN ('cancelled','returned') AND o.payment_status NOT IN ('void','refunded')";
export const paidOrder = eligibleOrder + " AND o.payment_status='paid'";
/** Money kept from an order: its total less what staff recorded as given back. */
export const receivedAmount = '(o.total-o.refunded_amount)';
export const refundedOrder = "(o.payment_status='refunded' OR o.refunded_amount>0)";
/** Eligible orders whose money has not been recorded as received. */
export const unpaidOrder = eligibleOrder + " AND o.payment_status IN ('pending','cod')";
/** The part of it that a courier or rider still has to hand over. */
export const codDueOrder = unpaidOrder + " AND o.payment_method='COD'";
/** An order that used an offer or had an amount taken off by staff. */
export const discountedOrder =
  '(o.discount>0 OR EXISTS (SELECT 1 FROM promotion_redemptions r WHERE r.business_id=o.business_id AND r.order_id=o.id))';
/** Orders returned before partial returns existed have no units on their lines. */
export const returnedUnits =
  "CASE WHEN o.status='returned' THEN i.quantity ELSE i.returned_quantity END";
const returnedOrder =
  "(o.status='returned' OR EXISTS (SELECT 1 FROM order_items i WHERE i.business_id=o.business_id AND i.order_id=o.id AND i.returned_quantity>0))";
const SCOPES = {
  eligible: eligibleOrder,
  paid: paidOrder,
  unpaid: unpaidOrder,
  cod_due: codDueOrder,
  discounted: eligibleOrder + ' AND ' + discountedOrder,
  returned: returnedOrder,
  refunded: refundedOrder,
};
/** Who hands over the items: this business, or another one of the owner. */
const SUPPLIED_LINE =
  'SELECT 1 FROM order_items i WHERE i.business_id=o.business_id AND i.order_id=o.id AND i.source_business_id<>i.business_id';
const FULFILLMENT = {
  own: `NOT EXISTS (${SUPPLIED_LINE})`,
  shared: `EXISTS (${SUPPLIED_LINE})`,
  // Still waiting for the supplying business to pack its part.
  to_pack: `o.status IN ('pending','confirmed','processing') AND EXISTS (${SUPPLIED_LINE} AND i.packed_at IS NULL)`,
};
export const FULFILLMENT_FILTERS = Object.keys(FULFILLMENT);
export const ORDER_SCOPES = Object.keys(SCOPES);
export function bounds({ from, to }) {
  const start = new Date(from + 'T00:00:00+06:00');
  const end = new Date(Date.parse(to + 'T00:00:00+06:00') + 86400000);
  return [start, end];
}
export function orderFilter(
  {
    from,
    to,
    scope,
    status,
    source,
    search,
    paymentStatus,
    customerId,
    referral,
    promotionId,
    productId,
    returnReason,
    category,
    fulfillment,
    deliveryKind,
    request,
  },
  businessId,
) {
  const clauses = ['o.business_id=?'],
    params = [businessId];
  if (from && to) {
    clauses.push('o.created_at>=? AND o.created_at<?');
    params.push(...bounds({ from, to }));
  }
  if (scope) clauses.push(SCOPES[scope]);
  if (source) {
    clauses.push('o.source=?');
    params.push(source);
  }
  if (status) {
    clauses.push('o.status=?');
    params.push(status);
  }
  if (paymentStatus) {
    clauses.push('o.payment_status=?');
    params.push(paymentStatus);
  }
  if (customerId) {
    clauses.push('o.customer_id=?');
    params.push(customerId);
  }
  if (referral === 'none') clauses.push('o.referral_link_id IS NULL');
  else if (referral) {
    clauses.push('o.referral_link_id=?');
    params.push(referral);
  }
  if (promotionId) {
    clauses.push(
      'EXISTS (SELECT 1 FROM promotion_redemptions r WHERE r.business_id=o.business_id AND r.order_id=o.id AND r.promotion_id=?)',
    );
    params.push(promotionId);
  }
  if (productId) {
    clauses.push(
      'EXISTS (SELECT 1 FROM order_items i WHERE i.business_id=o.business_id AND i.order_id=o.id AND i.product_id=?)',
    );
    params.push(productId);
  }
  if (returnReason) {
    clauses.push(
      'EXISTS (SELECT 1 FROM order_events e WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.return_reason=?)',
    );
    params.push(returnReason);
  }
  if (category) {
    clauses.push(
      'EXISTS (SELECT 1 FROM order_items i JOIN products p ON p.business_id=COALESCE(i.source_business_id,i.business_id) AND p.id=i.product_id WHERE i.business_id=o.business_id AND i.order_id=o.id AND lower(p.category)=lower(?))',
    );
    params.push(category);
  }
  if (fulfillment) clauses.push(FULFILLMENT[fulfillment]);
  if (deliveryKind) {
    clauses.push('o.delivery_kind=?');
    params.push(deliveryKind);
  }
  if (request) clauses.push('EXISTS (SELECT 1 FROM order_requests r WHERE r.active_order_id=o.id)');
  if (search) {
    clauses.push('(o.order_number ILIKE ? OR c.name ILIKE ?)');
    params.push(containsPattern(search), containsPattern(search));
  }
  return { where: clauses.join(' AND '), params };
}
