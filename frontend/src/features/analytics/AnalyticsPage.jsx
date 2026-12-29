import { BarChart3, Banknote, Clock, Receipt, ShoppingCart } from 'lucide-react';
import { Link } from 'react-router';
import { useBusiness } from '../../app/businessContext.js';
import { getAnalytics } from '../operations/operationsApi.js';
import { useResource } from '../../shared/lib/useResource.js';
import { usePeriod } from '../../shared/lib/usePeriod.js';
import { formatNumber } from '../../shared/lib/format.js';
import { formatMoney } from '../../shared/lib/money.js';
import { Button } from '../../shared/ui/Button.jsx';
import { Card, CardHeader, PageHeader } from '../../shared/ui/Card.jsx';
import { Stat } from '../../shared/ui/display.jsx';
import { PeriodPicker } from '../../shared/ui/PeriodPicker.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { SourceLabel } from '../../shared/ui/statusBadges.jsx';
import { td, th, tr } from '../../shared/ui/table.js';

const plural = (n, word) => `${formatNumber(n)} ${word}${n === 1 ? '' : 's'}`;

const DEFINITION_LABELS = [
  ['placed', 'Orders placed'],
  ['eligible', 'Counted orders'],
  ['orderValue', 'Order value'],
  ['paidRevenue', 'Paid revenue'],
  ['awaitingPayment', 'Awaiting payment'],
  ['refunded', 'Refunded'],
  ['cogs', 'Cost of goods'],
  ['profit', 'Estimated profit'],
  ['attribution', 'Dates'],
];

/** Viewers can read analytics but not open orders, so their links are plain text. */
function OrderLink({ role, to, children, ...rest }) {
  if (role === 'viewer') return <span>{children}</span>;
  return (
    <Link to={to} {...rest}>
      {children}
    </Link>
  );
}

export default function AnalyticsPage() {
  const { business, role } = useBusiness();
  const period = usePeriod();
  const { range } = period;
  const resource = useResource(`analytics:${business.id}:${range.from}:${range.to}`, (s) =>
    getAnalytics(business.id, s, range),
  );
  const data = resource.data;
  const money = (value) =>
    value === null || value === undefined
      ? 'Unavailable'
      : formatMoney(value, data?.currency ?? business.currency);
  const ordersLink = (extra) =>
    `/app/${business.id}/orders?` + new URLSearchParams({ ...range, ...extra });

  return (
    <>
      <PageHeader
        title="Analytics"
        desc="Sales, payments and costs from recorded orders. Every number is explained below."
      />
      <PeriodPicker period={period} />

      {resource.status === 'loading' && (
        <Card>
          <Skeleton className="m-5 h-48" />
        </Card>
      )}
      {resource.status === 'error' && (
        <Card>
          <ErrorState
            body="Analytics couldn't be loaded. Periods can be at most 366 days."
            action={<Button onClick={resource.reload}>Try again</Button>}
          />
        </Card>
      )}
      {resource.status === 'ready' && data.totals.placed === 0 && (
        <Card>
          <EmptyState
            icon={<BarChart3 />}
            title="No orders in this period"
            body="Choose a longer period, or share your store link to get the first orders."
          />
        </Card>
      )}
      {resource.status === 'ready' && data.totals.placed > 0 && (
        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label="Paid revenue"
              value={money(data.totals.paidRevenue)}
              icon={<Banknote />}
              foot={
                <OrderLink
                  role={role}
                  className="text-primary hover:underline"
                  to={ordersLink({ scope: 'paid' })}
                >
                  {plural(data.totals.paidOrders, 'paid order')}
                </OrderLink>
              }
            />
            <Stat
              label="Awaiting payment"
              value={money(data.totals.awaitingPayment.value)}
              icon={<Clock />}
              foot={`${plural(data.totals.awaitingPayment.orders, 'order')}, mostly cash on delivery`}
            />
            <Stat
              label="Order value"
              value={money(data.totals.orderValue)}
              icon={<ShoppingCart />}
              foot={
                <OrderLink
                  role={role}
                  className="text-primary hover:underline"
                  to={ordersLink({ scope: 'eligible' })}
                >
                  {plural(data.totals.eligible, 'counted order')}
                </OrderLink>
              }
            />
            <Stat
              label="Orders placed"
              value={formatNumber(data.totals.placed)}
              icon={<Receipt />}
              foot={`${data.totals.cancelled} cancelled · ${data.totals.returned} returned`}
            />
          </div>

          {data.finance && (
            <Card>
              <CardHeader
                title="Profit estimate"
                desc="Paid revenue minus the cost saved at the time of sale and this period's expenses."
              />
              <dl className="grid gap-3 px-5 pb-5 sm:grid-cols-4">
                {[
                  ['Paid revenue', data.totals.paidRevenue],
                  ['Cost of goods', data.finance.cogs],
                  ['Expenses', data.finance.expenses],
                  ['Estimated profit', data.finance.profit],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-ui bg-surface-2 p-3">
                    <dt className="text-xs text-muted">{label}</dt>
                    <dd className="tabular text-lg font-semibold">{money(value)}</dd>
                  </div>
                ))}
              </dl>
              {data.finance.cogs === null && (
                <p className="px-5 pb-5 text-[13px] text-warning">
                  {data.finance.costGap === 'restricted'
                    ? 'Some paid items are supplied by a business whose costs you cannot see, so cost of goods and profit are incomplete.'
                    : 'Some paid items have no cost saved, so cost of goods and profit are unavailable. Add product costs so future orders keep them.'}
                </p>
              )}
            </Card>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="overflow-hidden">
              <CardHeader title="Sales by channel" desc="Where this period's orders came from" />
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className={th}>Channel</th>
                      <th className={`${th} text-right`}>Placed</th>
                      <th className={`${th} text-right`}>Order value</th>
                      <th className={`${th} text-right`}>Paid</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.bySource.map((row) => (
                      <tr key={row.source} className={tr}>
                        <td className={td}>
                          <OrderLink
                            role={role}
                            className="hover:underline"
                            to={ordersLink({ source: row.source })}
                            aria-label={`${row.source} orders`}
                          >
                            <SourceLabel source={row.source} />
                          </OrderLink>
                        </td>
                        <td className={`${td} text-right`}>{formatNumber(row.placed)}</td>
                        <td className={`${td} text-right whitespace-nowrap`}>
                          {money(row.orderValue)}
                        </td>
                        <td className={`${td} text-right whitespace-nowrap`}>
                          {money(row.paidRevenue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
            <Card>
              <CardHeader title="Top products" desc="Units in counted orders" />
              {data.topProducts.length === 0 ? (
                <p className="px-5 pb-5 text-[13px] text-muted">
                  No counted orders in this period.
                </p>
              ) : (
                <ol className="px-5 pb-5">
                  {data.topProducts.map((p, i) => (
                    <li
                      key={p.name}
                      className="flex items-center border-b border-line py-2 text-sm last:border-0"
                    >
                      <span className="w-8 text-muted">{i + 1}</span>
                      <span className="min-w-0 flex-1 font-medium">{p.name}</span>
                      <span>{plural(p.units, 'unit')}</span>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          </div>

          <Card className="p-5 text-[13px]">
            <div className="grid gap-3 sm:grid-cols-3">
              <p>
                <strong className="block text-lg">{formatNumber(data.buyers.buyers)}</strong>
                <span className="text-muted">buyers, {data.buyers.repeatBuyers} ordered again</span>
              </p>
              <p>
                <strong className="block text-lg">{formatNumber(data.buyers.newCustomers)}</strong>
                <span className="text-muted">new customer records</span>
              </p>
              <p>
                <strong className="block text-lg">{money(data.totals.refunded.value)}</strong>
                <span className="text-muted">
                  refunded on {plural(data.totals.refunded.orders, 'order')}
                </span>
              </p>
            </div>
          </Card>

          <Card className="p-5 text-[13px]">
            <details>
              <summary className="cursor-pointer font-semibold">
                How these numbers are calculated
              </summary>
              <dl className="mt-3 grid gap-2">
                {DEFINITION_LABELS.filter(([key]) => data.definitions[key]).map(([key, label]) => (
                  <div key={key} className="grid gap-0.5 sm:grid-cols-[10rem_1fr]">
                    <dt className="font-medium">{label}</dt>
                    <dd className="text-muted">{data.definitions[key]}</dd>
                  </div>
                ))}
              </dl>
            </details>
          </Card>
        </div>
      )}
    </>
  );
}
