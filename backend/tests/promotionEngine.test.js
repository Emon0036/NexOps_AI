import { describe, expect, it } from 'vitest';
import { allocate, evaluate, utcToZoned, zonedToUtc } from '../src/modules/promotions/engine.js';

// Commerce 2.2 E02B: exact-money promotion rules (no database).

const now = new Date('2027-01-10T00:00:00Z');
const line = (key, unitCents, quantity = 1, extra = {}) => ({
  key,
  productId: key,
  listingId: null,
  category: null,
  collectionIds: [],
  unitCents: BigInt(unitCents),
  quantity,
  ...extra,
});
const promo = (id, over = {}) => ({
  id: String(id),
  name: `Promo ${id}`,
  code: null,
  kind: 'percent',
  amountCents: null,
  percentBps: 1000n,
  maxDiscountCents: null,
  minSpendCents: null,
  scope: 'store',
  targets: [],
  startsAt: null,
  endsAt: null,
  usageLimit: null,
  perCustomerLimit: null,
  stackable: false,
  priority: 100,
  ...over,
});
const run = (lines, promotions, over = {}) =>
  evaluate({ lines, promotions, deliveryFeeCents: 8000n, now, ...over });
const selected = (...targets) => ({ scope: 'selected', targets });

describe('rounding', () => {
  it('rounds a percentage half-up once on the eligible total and splits it exactly', () => {
    // 3 × 0.05 = 0.15; 10% = 0.015 → 0.02, not three per-line roundings of 0.01.
    const lines = [line('1', 5), line('2', 5), line('3', 5)];
    const result = run(lines, [promo(1)]);
    expect(result.discount).toBe(2n);
    expect(result.lineDiscounts).toEqual([1n, 1n, 0n]);
    expect(result.total).toBe(15n - 2n + 8000n);
  });

  it('gives the remainder to the largest fractions and always adds up', () => {
    expect(allocate(100n, [1n, 1n, 1n])).toEqual([34n, 33n, 33n]);
    expect(allocate(10n, [999n, 1n])).toEqual([10n, 0n]);
    expect(allocate(0n, [5n])).toEqual([0n]);
  });

  it('takes fractional percentages without floating point', () => {
    expect(run([line('1', 99999)], [promo(1, { percentBps: 1250n })]).discount).toBe(12500n);
  });
});

describe('eligibility', () => {
  it('discounts a SKU in two targeted collections and on a Page only once', () => {
    const lines = [line('1', 100000, 1, { collectionIds: ['7', '8'] }), line('2', 50000)];
    const rule = promo(
      1,
      selected({ type: 'collection', key: '7' }, { type: 'collection', key: '8' }),
    );
    const result = run(lines, [rule]);
    expect(result.discount).toBe(10000n);
    expect(result.lineDiscounts).toEqual([10000n, 0n]);
  });

  it('applies one capped discount across a mixed basket', () => {
    const lines = [
      line('1', 300000, 1, { category: 'Clothing' }),
      line('2', 200000, 1, { productId: null, listingId: '9', category: 'Perfume' }),
    ];
    const rule = promo(1, {
      percentBps: 2000n,
      maxDiscountCents: 50000n,
      ...selected({ type: 'category', key: 'clothing' }, { type: 'listing', key: '9' }),
    });
    const result = run(lines, [rule]);
    expect(result.discount).toBe(50000n);
    expect(result.lineDiscounts).toEqual([30000n, 20000n]);
  });

  it('never takes off more than the eligible items cost', () => {
    const fixed = promo(1, { kind: 'fixed', percentBps: null, amountCents: 999999n });
    const result = run([line('1', 1000)], [fixed]);
    expect(result.discount).toBe(1000n);
    expect(result.total).toBe(8000n);
  });
});

describe('stacking', () => {
  const lines = [line('1', 100000)];

  it('uses the better of one exclusive offer or all stackable ones', () => {
    const stack = [promo(1, { stackable: true }), promo(2, { stackable: true, priority: 200 })];
    // Sequential: 10% then 10% of the rest = 190.00.
    expect(run(lines, [...stack, promo(3, { percentBps: 1500n })]).discount).toBe(19000n);
    const better = run(lines, [...stack, promo(3, { percentBps: 2500n })]);
    expect(better.discount).toBe(25000n);
    expect(better.applied.map((a) => a.id)).toEqual(['3']);
  });

  it('never combines two exclusive offers', () => {
    const result = run(lines, [promo(1), promo(2, { percentBps: 500n })]);
    expect(result.applied).toHaveLength(1);
    expect(result.discount).toBe(10000n);
  });

  it('reports a coupon that lost to a better offer, and unknown codes', () => {
    const offers = [promo(1, { percentBps: 3000n }), promo(2, { code: 'SAVE5', percentBps: 500n })];
    expect(run(lines, offers, { code: 'save5' }).coupon).toEqual({
      code: 'SAVE5',
      applied: false,
      reason: 'better_offer_applied',
    });
    expect(run(lines, offers, { code: 'NOPE' }).coupon.reason).toBe('unknown_code');
  });

  it('leaves a coupon out unless its code is given', () => {
    expect(run(lines, [promo(1, { code: 'HIDDEN' })]).discount).toBe(0n);
  });
});

describe('limits and schedules', () => {
  const lines = [line('1', 100000)];
  const reason = (over, extra = {}) =>
    run(lines, [promo(1, { code: 'X10', ...over })], { code: 'X10', ...extra }).coupon.reason;

  it('refuses expired, future, used-up and below-minimum campaigns', () => {
    expect(reason({ endsAt: now })).toBe('expired');
    expect(reason({ startsAt: new Date(now.getTime() + 1) })).toBe('not_started');
    expect(reason({ minSpendCents: 100001n })).toBe('min_spend');
    expect(reason({ usageLimit: 5 }, { usage: new Map([['1', { total: 5 }]]) })).toBe('used_up');
    expect(reason({ perCustomerLimit: 1 }, { usage: new Map([['1', { customer: 1 }]]) })).toBe(
      'customer_limit',
    );
    // A guest cannot be counted, so a limited offer needs a signed-in customer.
    const guest = { usage: new Map([['1', { total: 0, customer: null }]]) };
    expect(reason({ perCustomerLimit: 1 }, guest)).toBe('sign_in');
    expect(reason({}, guest)).toBeNull();
    expect(reason(selected({ type: 'product', key: '999' }))).toBe('no_eligible_items');
    expect(reason({ startsAt: now, endsAt: new Date(now.getTime() + 1) })).toBeNull();
  });

  it('waives delivery, and counts nothing when delivery is already free', () => {
    const free = promo(1, { kind: 'free_delivery', percentBps: null, minSpendCents: 100000n });
    expect(run(lines, [free]).deliveryFee).toBe(0n);
    expect(run(lines, [free], { deliveryFeeCents: 0n }).applied).toEqual([]);
  });

  it('converts store-zone wall-clock time to UTC and back', () => {
    const utc = zonedToUtc('2027-01-01T00:00', 'Asia/Dhaka');
    expect(utc.toISOString()).toBe('2026-12-31T18:00:00.000Z');
    expect(utcToZoned(utc, 'Asia/Dhaka')).toBe('2027-01-01T00:00');
    // Skipped when US clocks jump forward.
    expect(zonedToUtc('2027-03-14T02:30', 'America/New_York')).toBeNull();
  });
});
