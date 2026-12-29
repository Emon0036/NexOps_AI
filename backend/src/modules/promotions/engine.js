/**
 * Promotion rules (Commerce 2.2 E02B). Pure: no database, no clock of its own. All money is
 * BigInt minor units (cents); percentages are basis points (12.5% = 1250n).
 *
 * Stacking:
 * - At most one coupon code per quote. Promotions without a code apply automatically.
 * - A promotion is either exclusive or stackable. The quote takes the better of (a) the single
 *   best exclusive promotion alone, or (b) all stackable promotions together, applied one after
 *   another in priority order (then id) on what is left of each line. A tie goes to (b).
 * - A promotion counts each cart line once, however many of its collections, categories or Page
 *   links the line is in.
 * - min_spend is measured on the eligible lines before any discount.
 * - A percentage is rounded half-up to the cent once, on the eligible total (not per line), then
 *   capped by max_discount, then split over the lines by largest remainder so the parts add up.
 */

/**
 * @typedef {{ key: string, productId: string|null, listingId: string|null,
 *   category: string|null, collectionIds: string[], unitCents: bigint, quantity: number }} Line
 * @typedef {{ id: string, name: string, code: string|null, kind: 'fixed'|'percent'|'free_delivery',
 *   amountCents: bigint|null, percentBps: bigint|null, maxDiscountCents: bigint|null,
 *   minSpendCents: bigint|null, scope: 'store'|'selected',
 *   targets: { type: string, key: string }[], startsAt: Date|null, endsAt: Date|null,
 *   usageLimit: number|null, perCustomerLimit: number|null, stackable: boolean,
 *   priority: number }} Promotion
 */

function matches(line, target) {
  if (target.type === 'product') return line.productId === target.key;
  if (target.type === 'listing') return line.listingId === target.key;
  if (target.type === 'collection') return line.collectionIds.includes(target.key);
  return (line.category ?? '').toLocaleLowerCase('en') === target.key.toLocaleLowerCase('en');
}

export const eligibleLines = (promotion, lines) =>
  promotion.scope === 'store'
    ? lines.map((_, i) => i)
    : lines.flatMap((line, i) => (promotion.targets.some((t) => matches(line, t)) ? [i] : []));

/** Why a promotion cannot apply to this basket now, or null if it can. */
export function refusal(promotion, lines, { now, usage }) {
  if (promotion.startsAt && now < promotion.startsAt) return 'not_started';
  if (promotion.endsAt && now >= promotion.endsAt) return 'expired';
  const used = usage?.get(promotion.id);
  if (promotion.usageLimit !== null && (used?.total ?? 0) >= promotion.usageLimit) return 'used_up';
  if (promotion.perCustomerLimit !== null) {
    // null: a guest. A phone number or email typed at checkout proves nothing, so a limit per
    // customer can only be kept for signed-in ones.
    if (used?.customer === null) return 'sign_in';
    if ((used?.customer ?? 0) >= promotion.perCustomerLimit) return 'customer_limit';
  }
  const indexes = eligibleLines(promotion, lines);
  if (!indexes.length) return 'no_eligible_items';
  const spend = indexes.reduce((sum, i) => sum + lineTotal(lines[i]), 0n);
  if (promotion.minSpendCents !== null && spend < promotion.minSpendCents) return 'min_spend';
  return null;
}

const lineTotal = (line) => line.unitCents * BigInt(line.quantity);

/** Splits `total` over `weights` in proportion; the parts always add up to `total`. */
export function allocate(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0n);
  if (sum === 0n) return weights.map(() => 0n);
  const parts = weights.map((w) => (total * w) / sum);
  let left = total - parts.reduce((a, b) => a + b, 0n);
  const order = weights
    .map((w, i) => ({ i, remainder: (total * w) % sum }))
    .sort((a, b) => (a.remainder === b.remainder ? a.i - b.i : a.remainder > b.remainder ? -1 : 1));
  for (const { i } of order) {
    if (left === 0n) break;
    parts[i] += 1n;
    left -= 1n;
  }
  return parts;
}

/** Applies one promotion to what is left of each line; returns the amount taken off. */
function take(promotion, lines, remaining) {
  const indexes = eligibleLines(promotion, lines);
  const base = indexes.reduce((sum, i) => sum + remaining[i], 0n);
  let off =
    promotion.kind === 'percent'
      ? (base * promotion.percentBps + 5000n) / 10000n
      : promotion.amountCents;
  if (promotion.maxDiscountCents !== null && off > promotion.maxDiscountCents)
    off = promotion.maxDiscountCents;
  if (off > base) off = base;
  const parts = allocate(
    off,
    indexes.map((i) => remaining[i]),
  );
  indexes.forEach((i, n) => {
    remaining[i] -= parts[n];
  });
  return off;
}

/** The outcome of applying a set of promotions, in the given order. */
function combine(set, lines, deliveryFeeCents) {
  const remaining = lines.map(lineTotal);
  const applied = [];
  let discount = 0n;
  let delivery = deliveryFeeCents;
  for (const promotion of set) {
    if (promotion.kind === 'free_delivery') {
      // Nothing to waive (free already, or a second free-delivery rule) means it is not used up.
      if (delivery === 0n) continue;
      applied.push({ promotion, off: delivery });
      delivery = 0n;
      continue;
    }
    const off = take(promotion, lines, remaining);
    if (off === 0n) continue;
    discount += off;
    applied.push({ promotion, off });
  }
  return {
    applied,
    discount,
    delivery,
    saving: discount + (deliveryFeeCents - delivery),
    lineDiscounts: lines.map((line, i) => lineTotal(line) - remaining[i]),
  };
}

/**
 * @param {{ lines: Line[], deliveryFeeCents: bigint, promotions: Promotion[], code?: string|null,
 *   now: Date, usage?: Map<string, { total?: number, customer?: number | null }> }} input
 *   `deliveryFeeCents` is the fee after the store's own free-delivery threshold.
 */
export function evaluate({ lines, deliveryFeeCents, promotions, code = null, now, usage }) {
  const wanted = code ? code.trim().toUpperCase() : null;
  const coupon = wanted ? promotions.find((p) => p.code === wanted) : null;
  const context = { now, usage };
  const couponRefusal = !wanted ? null : coupon ? refusal(coupon, lines, context) : 'unknown_code';

  const candidates = [
    ...promotions.filter((p) => p.code === null),
    ...(coupon && !couponRefusal ? [coupon] : []),
  ]
    .filter((p) => !refusal(p, lines, context))
    .sort((a, b) => a.priority - b.priority || Number(BigInt(a.id) - BigInt(b.id)));

  let best = combine(
    candidates.filter((p) => p.stackable),
    lines,
    deliveryFeeCents,
  );
  for (const promotion of candidates.filter((p) => !p.stackable)) {
    const alone = combine([promotion], lines, deliveryFeeCents);
    if (alone.saving > best.saving) best = alone;
  }

  const subtotal = lines.reduce((sum, line) => sum + lineTotal(line), 0n);
  const couponUsed = Boolean(coupon && best.applied.some((a) => a.promotion.id === coupon.id));
  return {
    subtotal,
    discount: best.discount,
    deliveryFee: best.delivery,
    total: subtotal - best.discount + best.delivery,
    lineDiscounts: best.lineDiscounts,
    applied: best.applied.map(({ promotion, off }) => ({
      id: promotion.id,
      name: promotion.name,
      code: promotion.code,
      kind: promotion.kind,
      off,
    })),
    coupon: wanted
      ? {
          code: wanted,
          applied: couponUsed,
          reason: couponUsed ? null : (couponRefusal ?? 'better_offer_applied'),
        }
      : null,
  };
}

// ---------------------------------------------------------------------------------------------
// Schedules are typed as local wall-clock time in the store's zone and stored in UTC.

export function isTimeZone(zone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** The wall-clock time in `zone` at an instant, as "YYYY-MM-DDTHH:mm". */
export function utcToZoned(date, zone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** The instant at which clocks in `zone` show `local`. Null if that time is skipped by DST. */
export function zonedToUtc(local, zone) {
  const wanted = Date.parse(`${local}:00Z`);
  if (Number.isNaN(wanted)) return null;
  let guess = wanted;
  for (let i = 0; i < 3; i += 1) {
    const shown = Date.parse(`${utcToZoned(new Date(guess), zone)}:00Z`);
    if (shown === wanted) return new Date(guess);
    guess += wanted - shown;
  }
  return null;
}
