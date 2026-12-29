import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { businessPath } from '../../app/navigation.js';
import { canOpen } from '../../app/permissions.js';
import { formatMoney } from '../../shared/lib/money.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Button } from '../../shared/ui/Button.jsx';
import { Card } from '../../shared/ui/Card.jsx';
import { Field, Input, Textarea } from '../../shared/ui/form.jsx';
import { Skeleton } from '../../shared/ui/states.jsx';
import { RETURN_REASON_LABEL } from '../orders/returnReasons.js';
import { dailyReport, askCopilot } from './aiApi.js';

const prompts = {
  orders: 'Which orders are pending?',
  inventory: 'Show stock movements',
  finance: 'What is my profit?',
  products: 'Top products by units',
  customers: 'How many repeat customers?',
};
const morePrompts = [
  ['orders', 'Unpaid COD and refunds'],
  ['orders', 'Sales by Page'],
  ['orders', 'Which discounts were used?'],
  ['orders', 'Return reasons'],
  ['inventory', 'Variant sell-through'],
];
const titles = {
  channels: 'Sales by source',
  payments: 'Paid, to collect and refunded',
  discounts: 'Discount use',
  variants: 'Variant sell-through',
  returns: 'Returned items',
  summary: 'Today at a glance',
  sales: 'Sales',
  pending: 'Pending orders',
  stock: 'Current stock',
  finance: 'Revenue and costs',
  movements: 'Stock movements',
  customers: 'Customer trends',
  products: 'Top products by units',
};
const labels = {
  orders: 'Orders',
  pending: 'Pending',
  orderValue: 'Order value',
  collected: 'Marked paid',
  paidCount: 'Paid orders',
  revenue: 'Paid revenue',
  expenses: 'Expenses',
  cogs: 'Cost of goods sold',
  profit: 'Estimated profit',
  buyers: 'Distinct buyers',
  repeatBuyers: 'Repeat buyers',
  previousBuyers: 'Previous buyers',
  previousRepeat: 'Previous repeat buyers',
  added: 'Units added',
  removed: 'Units removed',
  netUnits: 'Net change',
  units: 'Units on hand',
  soldOut: 'Out of stock',
  low: 'Low stock',
  codCount: 'COD orders to collect',
  codReceivable: 'COD to collect',
  otherCount: 'Other unpaid orders',
  otherUnpaid: 'Other unpaid',
  refundedCount: 'Refunded orders',
  refundedValue: 'Refunded',
  discountOrders: 'Orders with a discount',
  discountTotal: 'Total discount',
  staffDiscount: 'Of that, given by staff',
  freeDelivery: 'Delivery fees waived',
  variantUnits: 'Units sold',
  unsoldVariants: 'Variants with no sales',
  returnedUnits: 'Units returned',
  returnOrders: 'Orders with returns',
};
const money = new Set([
  'orderValue',
  'collected',
  'revenue',
  'expenses',
  'cogs',
  'profit',
  'codReceivable',
  'otherUnpaid',
  'refundedValue',
  'discountTotal',
  'staffDiscount',
  'freeDelivery',
]);
const SOURCES = {
  storefront: 'Online store, direct',
  manual: 'Entered by staff',
  external: 'Connected store',
};
const orderScope = {
  finance: 'paid',
  payments: 'paid',
  discounts: 'discounted',
  returns: 'returned',
};

/** Columns of each breakdown: [heading, value of a row]. The first one names the row. */
function breakdown(topic, currency) {
  const amount = (value) => (value === null ? 'Unavailable' : formatMoney(value, currency));
  return {
    channels: [
      ['Source', (r) => (r.page ? 'Page: ' + r.label : SOURCES[r.source])],
      ['Orders', (r) => r.orders],
      ['Order value', (r) => amount(r.amount)],
      ['Marked paid', (r) => amount(r.collected)],
    ],
    categories: [
      ['Category', (r) => r.label ?? 'No category'],
      ['Units', (r) => r.units],
      ['Item sales', (r) => amount(r.amount)],
    ],
    discounts: [
      ['Offer', (r) => r.label + (r.detail ? ' (' + r.detail + ')' : '')],
      ['Uses', (r) => r.uses],
      ['Amount', (r) => amount(r.amount)],
    ],
    variants: [
      ['Variant', (r) => r.label + (r.detail ? ' (' + r.detail + ')' : '')],
      ['Sold', (r) => r.sold],
      ['On hand', (r) => r.onHand ?? 'With supplier'],
      ['Sell-through', (r) => (r.sellThrough === null ? '–' : r.sellThrough + '%')],
    ],
    returns: [
      ['Reason', (r) => RETURN_REASON_LABEL[r.reason] ?? 'Not recorded'],
      ['Units', (r) => r.units],
      ['Orders', (r) => r.orders ?? '–'],
    ],
  }[topic];
}

function Breakdown({ kind, rows, currency, link, empty }) {
  const [first, ...rest] = breakdown(kind, currency);
  if (!rows.length) return empty ? <p className="text-sm">{empty}</p> : null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-xs text-muted">
            <th scope="col" className="py-2 pr-2 text-left font-medium">
              {first[0]}
            </th>
            {rest.map(([heading]) => (
              <th scope="col" key={heading} className="py-2 pl-2 text-right font-medium">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-t border-line">
              <th scope="row" className="py-1 pr-2 text-left font-medium wrap-anywhere">
                {row.filter ? (
                  <Link
                    className="inline-flex min-h-11 items-center text-primary hover:underline"
                    to={link(row.filter)}
                  >
                    {first[1](row)}
                  </Link>
                ) : (
                  <span className="inline-flex min-h-11 items-center">{first[1](row)}</span>
                )}
              </th>
              {rest.map(([heading, value]) => (
                <td key={heading} className="py-1 pl-2 text-right tabular-nums">
                  {value(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
const ALERTS = {
  pending: (a) => plural(a.count, 'order is', 'orders are') + ' waiting to be confirmed',
  uncollected: (a, currency) =>
    plural(a.count, 'delivered order', 'delivered orders') +
    ' with cash still to collect' +
    (a.amount === null ? '' : ': ' + formatMoney(a.amount, currency)),
  soldOut: (a) => plural(a.count, 'active product is', 'active products are') + ' out of stock',
  low: (a) => plural(a.count, 'active product is', 'active products are') + ' running low',
};

/** Exact checks on current records, never AI: each opens the records it counted. */
function Alerts({ alerts, id, currency }) {
  return (
    <section aria-label="Needs attention" className="space-y-2">
      <h3 className="text-xs font-medium text-muted">
        Needs attention now, whatever the order date
      </h3>
      {alerts.length === 0 && <p className="text-sm">Nothing is waiting for you.</p>}
      {alerts.map((alert) => (
        <Link
          key={alert.key}
          className="flex min-h-11 items-center justify-between gap-3 rounded-ui bg-surface-2 px-3 py-2 text-sm hover:text-primary"
          to={
            alert.filter
              ? businessPath(id, 'orders') + '?' + new URLSearchParams(alert.filter)
              : businessPath(id, 'inventory') + '?status=alerts'
          }
        >
          {ALERTS[alert.key](alert, currency)}
          <ArrowRight size={14} className="shrink-0" aria-hidden="true" />
        </Link>
      ))}
    </section>
  );
}

function Report({ data, id }) {
  const { from, to, topic, metrics, asOf, currency, products, rows, ai, commentary } = data;
  const dates = new URLSearchParams({ from, to });
  const link = (filter) =>
    businessPath(id, 'orders') + '?' + dates + '&' + new URLSearchParams(filter);
  const orders =
    link({ scope: orderScope[topic] ?? 'eligible' }) +
    (topic === 'pending' ? '&status=pending' : '');
  const hasOrders = !['stock', 'movements'].includes(topic);
  const stock = 'soldOut' in metrics;
  return (
    <Card className="min-w-0 space-y-4 p-4 sm:p-5">
      <div>
        <h2 className="font-head text-[17px] leading-snug font-semibold">
          {topic === 'summary' && ai ? 'Period summary' : titles[topic]}
        </h2>
        <p className="mt-1 text-xs text-muted">
          {topic !== 'stock' && (
            <>
              {from}
              {to !== from ? ' – ' + to : ''} ·{' '}
            </>
          )}
          Asia/Dhaka · As of{' '}
          {new Date(asOf).toLocaleString('en-GB', {
            timeZone: 'Asia/Dhaka',
            dateStyle: 'medium',
            timeStyle: 'short',
          })}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3">
        {Object.entries(metrics).map(([key, value]) => (
          <div key={key} className="min-w-0 border-t border-line pt-3">
            <dt className="text-xs text-muted">{labels[key]}</dt>
            <dd className="mt-1 text-lg font-semibold wrap-anywhere tabular-nums">
              {value === null
                ? 'Unavailable'
                : money.has(key)
                  ? formatMoney(value, currency)
                  : value}
            </dd>
          </div>
        ))}
      </dl>
      {products &&
        (products.length ? (
          <ol className="divide-y divide-line">
            {products.map((p, i) => (
              <li className="flex justify-between gap-3 py-2 text-sm" key={i}>
                <span className="wrap-anywhere">{p.name}</span>
                <strong className="shrink-0">{p.units} units</strong>
              </li>
            ))}
          </ol>
        ) : (
          <p>No eligible product sales in this period.</p>
        ))}
      {rows && (
        <Breakdown
          kind={topic}
          rows={rows}
          currency={currency}
          link={link}
          empty="Nothing to break down for this period."
        />
      )}
      {data.categories?.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold">The same sales by category</h3>
          <Breakdown kind="categories" rows={data.categories} currency={currency} />
        </div>
      )}
      <div className="space-y-1 text-xs leading-5 text-muted">
        {topic === 'channels' && (
          <p>
            Each order counts under one source, so the sources add up to the order value once.
            Category figures are item prices after item discounts, without delivery or discounts
            staff gave on the whole order. Do not add them to the order value.
          </p>
        )}
        {topic === 'payments' && (
          <p>
            By order date. Collected money is less any part refunds recorded. Fully refunded orders
            are in neither the paid nor the unpaid figures.
          </p>
        )}
        {topic === 'discounts' && (
          <p>An order that used two offers appears under both; the total counts it once.</p>
        )}
        {topic === 'variants' && (
          <p>
            Sell-through = units sold and kept ÷ (those units + stock on hand now). Sales of your
            stock through your other stores are included, so a variant may show more units than its
            orders here.
          </p>
        )}
        {topic === 'returns' && (
          <p>
            Units that came back from orders placed in this period, including orders returned in
            full. Staff choose the reason when they record a return.
          </p>
        )}
        {hasOrders && !['payments', 'returns'].includes(topic) && (
          <p>
            By order date. Excludes cancelled, returned, void and refunded orders. Unpaid COD counts
            toward order value, not collected cash.
          </p>
        )}
        {topic === 'finance' && (
          <p>
            Profit = paid totals after discounts, including delivery, minus snapshot costs and
            recorded expenses. Not a payment-date cash flow.
          </p>
        )}
        {topic === 'customers' && (
          <p>
            Repeat buyers placed at least two eligible orders within a period. Previous period:{' '}
            {data.previous.from} – {data.previous.to}.
          </p>
        )}
        {data.partlyReturned > 0 && (
          <p>
            {plural(data.partlyReturned, 'paid order', 'paid orders')} had items returned but no
            refund recorded. If you gave money back, record it on the order; profit is lower.
          </p>
        )}
        {data.costGap === 'restricted' ? (
          <p>
            Profit is incomplete: some items are supplied by a business whose costs you cannot see.
          </p>
        ) : (
          Object.values(metrics).includes(null) && (
            <p>Unavailable figures have missing historical costs or incompatible currencies.</p>
          )
        )}
        {stock && <p>Live stock · Active products at or below their individual thresholds.</p>}
      </div>
      {data.alerts && <Alerts alerts={data.alerts} id={id} currency={currency} />}
      {ai && (
        <p className="border-l-2 border-primary pl-3 text-[13px]">
          {commentary ? (
            <>
              <strong>AI-selected insight · </strong>
              {commentary}
            </>
          ) : ai === 'off' ? (
            'AI commentary is off. Figures come directly from records.'
          ) : ai === 'limit' ? (
            'Daily AI limit reached. Figures are still available.'
          ) : (
            'AI commentary unavailable. Exact figures are shown above.'
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-x-5 text-[13px] font-medium text-primary">
        {hasOrders && (
          <Link className="inline-flex min-h-11 items-center gap-1" to={orders}>
            {orderScope[topic] === 'paid' ? 'Paid orders' : 'View orders'} <ArrowRight size={14} />
          </Link>
        )}
        {topic === 'payments' && (
          <>
            <Link className="flex min-h-11 items-center" to={link({ scope: 'cod_due' })}>
              COD to collect
            </Link>
            <Link className="flex min-h-11 items-center" to={link({ scope: 'refunded' })}>
              Refunded orders
            </Link>
          </>
        )}
        {data.previous && (
          <Link
            className="flex min-h-11 items-center"
            to={
              businessPath(id, 'orders') +
              '?' +
              new URLSearchParams(data.previous) +
              '&scope=eligible'
            }
          >
            Previous orders
          </Link>
        )}
        {topic === 'summary' && metrics.pending > 0 && (
          <Link className="flex min-h-11 items-center" to={orders + '&status=pending'}>
            Review pending
          </Link>
        )}
        {topic === 'finance' && (
          <Link
            className="flex min-h-11 items-center"
            to={businessPath(id, 'finance') + '?' + dates}
          >
            View expenses
          </Link>
        )}
        {(stock || topic === 'movements') && (
          <Link
            className="flex min-h-11 items-center"
            to={businessPath(id, 'inventory') + (stock ? '?status=alerts' : '?' + dates)}
          >
            {stock ? 'Stock alerts' : 'View movements'}
          </Link>
        )}
      </div>
    </Card>
  );
}

export function Copilot({ businessId, role, context, children }) {
  const resultRef = useRef(null);
  const [detail, setDetail] = useState(false);
  const [question, setQuestion] = useState(
    Object.hasOwn(prompts, context) && canOpen(role, context) ? prompts[context] : '',
  );
  const [from, setFrom] = useState(''),
    [to, setTo] = useState('');
  const [answer, setAnswer] = useState(null),
    [pending, setPending] = useState(false),
    [error, setError] = useState('');
  const daily = useResource('daily:' + businessId + ':' + role, (s) => dailyReport(businessId, s));
  async function submit(event) {
    event.preventDefault();
    if (pending || !question.trim()) return;
    if (
      Boolean(from) !== Boolean(to) ||
      (from && to && (from > to || Date.parse(to) - Date.parse(from) > 365 * 86400000))
    ) {
      setError('Select both dates in order, up to 366 days.');
      return;
    }
    setPending(true);
    setError('');
    setAnswer(null);
    try {
      setAnswer(
        await askCopilot(businessId, {
          question: question.trim(),
          ...(from && to ? { from, to } : {}),
        }),
      );
      requestAnimationFrame(() => resultRef.current?.focus());
    } catch (e) {
      setError(
        e.status === 403
          ? 'Your role cannot access this report.'
          : e.message || 'Report unavailable. Try again.',
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      {children && (
        <div className="mb-4 flex flex-wrap gap-2">
          {['Business reports', 'Inventory detail'].map((name, i) => (
            <Button
              key={name}
              size="sm"
              aria-pressed={detail === !!i}
              variant={detail === !!i ? 'secondary' : 'ghost'}
              onClick={() => setDetail(!!i)}
            >
              {name}
            </Button>
          ))}
        </div>
      )}
      {detail ? (
        children
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-2">
          <div className="min-w-0 space-y-4">
            <Card className="p-4 sm:p-5">
              <form className="space-y-4" onSubmit={submit}>
                <div>
                  <h2 className="font-head text-[17px] leading-snug font-semibold">
                    Business copilot
                  </h2>
                  <p className="mt-1 text-[13px] text-muted">
                    Read-only reports from your business records.
                  </p>
                </div>
                <Field label="Your question">
                  {(ids) => (
                    <Textarea
                      {...ids}
                      rows={2}
                      maxLength={500}
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      placeholder="আজ কত টাকার অর্ডার এসেছে?"
                    />
                  )}
                </Field>
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    'আজ কত টাকার অর্ডার এসেছে?',
                    ...Object.entries(prompts)
                      .filter(([key]) => canOpen(role, key))
                      .map(([, q]) => q),
                    ...(canOpen(role, 'inventory') ? ['Low stock'] : []),
                  ].map((q) => (
                    <button
                      key={q}
                      type="button"
                      className="min-h-11 cursor-pointer rounded-ui border border-line px-3 text-left text-[13px] hover:bg-surface-2"
                      onClick={() => setQuestion(q)}
                    >
                      {q}
                    </button>
                  ))}
                </div>
                <details>
                  <summary className="cursor-pointer py-2 text-[13px] font-medium text-primary">
                    More reports
                  </summary>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {morePrompts
                      .filter(([area]) => canOpen(role, area))
                      .map(([, q]) => (
                        <button
                          key={q}
                          type="button"
                          className="min-h-11 cursor-pointer rounded-ui border border-line px-3 text-left text-[13px] hover:bg-surface-2"
                          onClick={() => setQuestion(q)}
                        >
                          {q}
                        </button>
                      ))}
                  </div>
                </details>
                <details>
                  <summary className="cursor-pointer text-[13px] font-medium text-primary py-2">
                    {from && to ? from + ' – ' + to : 'Date range · Today in Dhaka'}
                  </summary>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="From">
                      {(ids) => (
                        <Input
                          {...ids}
                          type="date"

                          value={from}
                          onChange={(e) => setFrom(e.target.value)}
                        />
                      )}
                    </Field>
                    <Field label="Through">
                      {(ids) => (
                        <Input
                          {...ids}
                          type="date"

                          value={to}
                          onChange={(e) => setTo(e.target.value)}
                        />
                      )}
                    </Field>
                  </div>
                  <p className="text-xs leading-5 text-muted">
                    Defaults to today in Dhaka. Dates in your question take priority. Select up to
                    366 days.
                  </p>
                </details>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={!question.trim()}
                  loading={pending}
                >
                  Ask AI
                </Button>
                {pending && <p role="status">Checking your records…</p>}
                {error && (
                  <p role="alert" className="text-sm text-danger">
                    {error}
                  </p>
                )}
              </form>
            </Card>
            <div
              ref={resultRef}
              tabIndex={-1}
              className="scroll-mt-4 rounded-ui focus-visible:outline-primary"
              aria-live="polite"
            >
              {answer && <Report data={answer} id={businessId} />}
            </div>
          </div>
          <div className="min-w-0 space-y-2">
            {daily.status === 'loading' && <Skeleton className="h-56" />}
            {daily.status === 'error' && <p>Daily summary unavailable.</p>}
            {daily.data && <Report data={daily.data} id={businessId} />}
            <Button variant="ghost" size="sm" icon={<RefreshCw />} onClick={daily.reload}>
              Refresh summary
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
