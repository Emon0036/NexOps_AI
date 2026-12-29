import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../shared/errors.js';
import { hasCapability } from '../../shared/security/permissions.js';
import { createAiProvider } from './ai.provider.js';
import { reserveAiQuota, PROVIDER_FAILURES } from './ai.service.js';
import { findSettings, recordUsage } from './ai.repository.js';
import * as repo from './copilot.repository.js';

// The first matching topic is answered, but the role must be allowed every topic the question
// touches. Narrow topics come before the broad ones that share their words.
const intents = [
  [
    'channels',
    'orders.read',
    /\bpages?\b|referr|traffic|channels?\b|(?:sales|orders?|revenue) by (?:category|source)|category sales|পেজ|পেইজ|ক্যাটাগরি|উৎস/i,
  ],
  ['returns', 'orders.read', /\breturns?\b(?!\s+(?:customer|buyer))|\breturned\b|ফেরত/i],
  ['discounts', 'orders.read', /discount|coupon|promo|\boffers?\b|ছাড়|ছাড়|কুপন|অফার/i],
  [
    'variants',
    'inventory.read',
    /variant|sell.?through|by (?:size|colou?r)|ভ্যারিয়েন্ট|ভ্যারিয়েন্ট|সাইজ/i,
  ],
  [
    'finance',
    'finance.read',
    /profit|revenue|cogs|cost|expense|margin|spend|খরচ|ব্যয়|লাভ|(?:^|\s)(?:আয়|আয়)|মুনাফা|ব্যয়|রাজস্ব/i,
  ],
  [
    'payments',
    'orders.read',
    /\bcod\b|receivable|\brefund|unpaid|outstanding|to collect|রিফান্ড|বাকি|পাওনা/i,
  ],
  ['movements', 'inventory.read', /movement|stock change|adjustment|মজুত পরিবর্তন|স্টক পরিবর্তন/i],
  ['stock', 'inventory.read', /stock|inventory|units left|মজুত|স্টক/i],
  [
    'products',
    'orders.read',
    /best.sell|top product|product performance|popular|most sold|বেশি বিক্রি|জনপ্রিয়/i,
  ],
  ['customers', 'customers.read', /customer|buyer|ক্রেতা|গ্রাহক/i],
  ['pending', 'orders.read', /\bpending\b|unconfirmed|পেন্ডিং|অপেক্ষমাণ/i],
  ['sales', 'orders.read', /sales?|orders?|paid|cash|collect|অর্ডার|বিক্রি|আদায়|আদায়/i],
  ['summary', 'orders.read', /summary|overview|সারাংশ/i],
];
function topicFor(role, question) {
  const matches = intents.filter(([, , pattern]) => pattern.test(question));
  if (matches.some(([, cap]) => !hasCapability(role, cap)))
    throw new AppError(403, 'FORBIDDEN', 'Your role cannot access this report.');
  if (
    !matches.length ||
    /\b(delete|cancel|update|change price|refund (?:the|this|that|order|customer|it|nx|#|\d)|create|modify|ship|mark paid)\b|বাতিল কর|মুছে ফেল/i.test(
      question,
    )
  )
    throw new AppError(
      422,
      'UNSUPPORTED_REPORT',
      'Read-only reports only. Try orders, customers, top products, stock or profit.',
    );
  return matches[0][0];
}

function dates(asOf, { question = '', from, to }) {
  const date = new Date(asOf.getTime() + 6 * 3600000);
  const day = (offset) => new Date(date.getTime() - offset * 86400000).toISOString().slice(0, 10);
  if (/yesterday|গতকাল/i.test(question)) return { from: day(1), to: day(1) };
  if (/today|আজ/i.test(question)) return { from: day(0), to: day(0) };
  if (/last 7 days|গত [৭7] দিন/i.test(question)) return { from: day(6), to: day(0) };
  if (/last 30 days|গত (৩০|30) দিন/i.test(question)) return { from: day(29), to: day(0) };
  if (/this month|এই মাস/i.test(question)) return { from: day(date.getUTCDate() - 1), to: day(0) };
  if (/\b(week|month|year|days|last|tomorrow)\b|\d{4}-\d{2}|গত |আগামী/i.test(question))
    throw new AppError(
      422,
      'UNSUPPORTED_PERIOD',
      'Choose the dates below and ask without a time phrase.',
    );
  return from ? { from, to } : { from: day(0), to: day(0) };
}

export async function report(db, { businessId: id, role }, actor, input = {}) {
  const topic = topicFor(role, input.question ?? 'summary');
  return withTransaction(db, async (conn) => {
    const { currency, asOf } = await repo.snapshot(conn, id);
    const range = dates(asOf, input);
    const metrics = {};
    const result = { topic, currency, asOf, ...range, timezone: 'Asia/Dhaka', metrics };
    if (['sales', 'pending', 'summary'].includes(topic))
      Object.assign(metrics, await repo.orders(conn, id, range, currency, topic === 'pending'));
    if (topic === 'payments')
      Object.assign(metrics, await repo.payments(conn, id, range, currency));
    if (topic === 'discounts')
      Object.assign(result, await repo.discounts(conn, id, range, currency));
    if (topic === 'variants') Object.assign(result, await repo.variants(conn, id, range));
    if (topic === 'returns') Object.assign(result, await repo.returns(conn, id, range));
    if (topic === 'channels') {
      Object.assign(metrics, await repo.orders(conn, id, range, currency, false));
      delete metrics.pending;
      Object.assign(result, await repo.channels(conn, id, range, currency));
    }
    if ((topic === 'summary' && hasCapability(role, 'inventory.read')) || topic === 'stock')
      Object.assign(metrics, await repo.stock(conn, id));
    if (topic === 'finance') {
      const { costGap, partlyReturned, ...figures } = await repo.finance(
        conn,
        id,
        range,
        currency,
        actor.userId,
      );
      Object.assign(metrics, figures);
      Object.assign(result, { costGap, partlyReturned });
    }
    if (topic === 'movements') Object.assign(metrics, await repo.movements(conn, id, range));
    if (topic === 'customers') {
      const start = Date.parse(range.from);
      const duration = Date.parse(range.to) - start + 86400000;
      const previous = {
        from: new Date(start - duration).toISOString().slice(0, 10),
        to: new Date(start - 86400000).toISOString().slice(0, 10),
      };
      const prior = await repo.customers(conn, id, previous);
      Object.assign(metrics, await repo.customers(conn, id, range), {
        previousBuyers: prior.buyers,
        previousRepeat: prior.repeatBuyers,
      });
      result.previous = previous;
    }
    if (topic === 'products') result.products = await repo.products(conn, id, range);
    if (!input.question) {
      const alerts = await repo.openOrders(conn, id, currency);
      for (const key of ['soldOut', 'low'])
        if (key in metrics) alerts.push({ key, count: metrics[key] });
      result.alerts = alerts.filter((a) => a.count > 0);
    }
    return result;
  });
}

// The model can prioritize and combine applicable clauses, not author numbers, links or claims.
// Only coarse signals cross the provider boundary, never a question, identifier or monetary amount.
function explanations({ topic, metrics: m, products, rows = [], costGap, partlyReturned }) {
  const options = {};
  if (topic === 'payments') {
    if (m.codCount > 0)
      options.receivable = 'Cash on delivery is owed to you until staff record it as received.';
    if (m.refundedCount > 0)
      options.refunded =
        'Money given back is not counted as collected. Fully refunded orders are left out of order value too.';
    if (!m.codCount && !m.refundedCount)
      options.settled = 'No cash on delivery is waiting and no refund is recorded for this period.';
  }
  if (topic === 'discounts')
    options[m.discountOrders ? 'offers' : 'unused'] = m.discountOrders
      ? 'Uses show how often an offer was applied, not extra sales caused by it.'
      : 'No eligible order used a discount in this period.';
  if (topic === 'variants') {
    if (rows.some((r) => r.sold > 0 && r.onHand === 0))
      options.soldThrough = 'Some variants that sold are now out of stock. Check them first.';
    if (m.unsoldVariants > 0)
      options.slow = 'Some active variants had no sales in this period. Compare a longer range.';
    options.sellThrough = 'Sell-through compares units sold in the period with stock on hand now.';
  }
  if (topic === 'returns') {
    if (rows.some((r) => r.reason === null))
      options.unrecorded = 'Choose a reason when recording a return so these units are explained.';
    options[m.returnedUnits ? 'reasons' : 'noReturns'] = m.returnedUnits
      ? 'Start with the most common recorded reason and open its orders.'
      : 'No units have come back from orders placed in this period.';
  }
  if (topic === 'channels' && m.orders > 0) {
    options.once = 'Each order counts under one source, so the sources add up to order value once.';
    options.category = 'Category sales are the same orders seen by item. Do not add them on top.';
  }
  if (topic === 'finance' && partlyReturned > 0)
    options.partial =
      'Some paid orders had items returned with no refund recorded. Record it if you gave money back.';
  if (m.pending > 0) options.pending = 'Review pending orders before confirming dispatch.';
  if (m.orders === 0)
    options.empty =
      topic === 'pending'
        ? 'No eligible orders from this period are still pending.'
        : 'No eligible orders were placed in this period. Try a longer range.';
  if (m.orders > 0)
    options.cash =
      'Order value includes unpaid orders. Only orders marked paid count as collected.';
  if (m.soldOut > 0) options.restock = 'Prioritize sold-out items before low-stock items.';
  if (m.low > 0) options.low = 'Check replenishment lead times for items at their stock threshold.';
  if (topic === 'stock')
    options.current = 'Stock reflects current quantities, not a historical balance.';
  if (topic === 'finance') {
    options.basis = 'Compare paid orders with recorded expenses, not with unpaid COD orders.';
    if (costGap === 'restricted')
      options.restricted =
        'Some items are supplied by a business whose costs you cannot see, so profit is incomplete.';
    else if (m.cogs === null)
      options.cost =
        'Do not estimate profit from current catalog costs. Check the original order snapshots and currency.';
    else if (m.profit.startsWith('-'))
      options.loss = 'Costs and expenses exceed paid revenue. Review expenses and discounts.';
  }
  if (topic === 'customers' && m.previousBuyers !== m.buyers)
    options.trend =
      m.buyers > m.previousBuyers
        ? 'More distinct buyers placed orders than in the preceding period.'
        : 'Fewer distinct buyers placed orders than in the preceding period.';
  if (topic === 'customers')
    options.repeat =
      'Repeat buyers placed multiple eligible orders within this range, not necessarily over their lifetime.';
  if (topic === 'products')
    options.rank = products.length
      ? 'Ranking is by units ordered, not margin. Check stock before promoting a bestseller.'
      : 'No eligible product lines were found. Try a wider range.';
  if (topic === 'movements')
    options.flow =
      'Net movement includes adjustments and restorations as well as order deductions.';
  return options;
}

export async function askCopilot(db, config, membership, actor, input) {
  const result = await report(db, membership, actor, input);
  const { businessId } = membership;
  if (!config.ai.configured || !(await findSettings(db, businessId))?.disclosure_accepted_at)
    return { ...result, ai: 'off' };
  if (!(await reserveAiQuota(db, config, businessId))) return { ...result, ai: 'limit' };
  const started = Date.now();
  const options = explanations(result);
  let completion,
    outcome = 'invalid_response',
    commentary;
  try {
    completion = await createAiProvider(config.ai).complete({
      system:
        'Explain this business report by selecting the most useful applicable observations, in priority order. Return JSON {"points":["key"]} using one or two keys from options only.',
      user: JSON.stringify({ topic: result.topic, options }),
    });
    const { points } = JSON.parse(completion.content);
    if (
      Array.isArray(points) &&
      points.length >= 1 &&
      points.length <= 2 &&
      points.every((k) => typeof k === 'string' && Object.hasOwn(options, k))
    ) {
      commentary = [...new Set(points)].map((k) => options[k]).join(' ');
      outcome = 'ok';
    }
  } catch (error) {
    outcome =
      PROVIDER_FAILURES[error.code]?.outcome ??
      (completion ? 'invalid_response' : 'provider_error');
  }
  await recordUsage(db, {
    businessId,
    userId: actor.userId,
    kind: 'assistant',
    outcome,
    promptTokens: completion?.promptTokens,
    completionTokens: completion?.completionTokens,
    latencyMs: Date.now() - started,
  });
  return { ...result, ai: commentary ? 'ready' : 'unavailable', commentary };
}
