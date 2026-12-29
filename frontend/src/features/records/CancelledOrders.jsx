import { PackageX } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useBusiness } from '../../app/businessContext.js';
import { formatDay } from '../../shared/lib/format.js';
import { formatMoney } from '../../shared/lib/money.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { Segmented } from '../../shared/ui/Tabs.jsx';
import { CANCEL_REASON_LABEL } from '../orders/cancelReasons.js';
import { listRecords } from '../operations/operationsApi.js';
import { RecordSearch, RecordTable } from './RecordTable.jsx';

const WHO = [
  { value: '', label: 'Everyone' },
  { value: 'customer', label: 'Customer asked' },
  { value: 'store', label: 'Store cancelled' },
];
const money = (value, currency) =>
  value === null ? 'Mixed currencies' : formatMoney(value, currency ?? undefined);

const columns = (businessId) => [
  { header: 'Customer', cell: (c) => <span className="font-medium">{c.name}</span> },
  { header: 'Phone', cell: (c) => c.phone || '—' },
  {
    header: 'Cancelled',
    cell: (c) => (
      <Badge tone={c.cancelled > 1 ? 'warning' : 'neutral'}>
        {c.cancelled} of {c.orders} {c.orders === 1 ? 'order' : 'orders'}
      </Badge>
    ),
  },
  { header: 'Customer asked', cell: (c) => c.askedByCustomer },
  { header: 'Store cancelled', cell: (c) => c.cancelled - c.askedByCustomer },
  {
    header: 'Last reason given',
    cell: (c) => (c.lastReason ? (CANCEL_REASON_LABEL[c.lastReason] ?? c.lastReason) : '—'),
  },
  { header: 'Value', cell: (c) => money(c.value, c.currency) },
  { header: 'Last cancelled', cell: (c) => formatDay(c.lastCancelledAt) },
  {
    header: 'Orders',
    hidden: true,
    cell: (c) => (
      <Link
        className="font-bold text-primary hover:underline"
        to={`/app/${businessId}/orders?customerId=${c.customerId}&status=cancelled`}
        aria-label={`Cancelled orders of ${c.name}`}
      >
        View
      </Link>
    ),
  },
];

/** Customers whose orders were cancelled after they were placed. Owners and managers only. */
export function CancelledOrders() {
  const { business } = useBusiness();
  const [query, setQuery] = useState({ search: '', by: '', page: 1 });
  const { search, by, page } = query;
  const resource = useResource(`cancellations:${business.id}:${by}:${search}:${page}`, (s) =>
    listRecords(business.id, 'cancellations', query, s),
  );
  const summary = resource.data?.summary;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <RecordSearch
          label="Search customers who cancelled"
          placeholder="Name, phone or email"
          onSearch={(value) => setQuery({ by, search: value, page: 1 })}
        />
        <Segmented
          label="Who cancelled"
          options={WHO}
          value={by}
          onChange={(value) => setQuery({ search, by: value, page: 1 })}
        />
      </div>
      <p className="mb-4 max-w-[95ch] text-[13px] text-muted">
        {summary?.orders > 0 && (
          <strong className="text-fg">
            {summary.orders} cancelled {summary.orders === 1 ? 'order' : 'orders'} worth{' '}
            {money(summary.value, summary.currency)}, {summary.askedByCustomer} at the customer’s
            request.{' '}
          </strong>
        )}
        “Customer asked” means they sent the request from their account and you approved it. If
        someone cancels by phone and you cancel the order for them, it counts as “Store cancelled”.
      </p>
      <RecordTable
        resource={resource}
        columns={columns(business.id)}
        rowKey={(c) => c.customerId}
        noun="customers"
        onPage={(next) => setQuery({ ...query, page: next })}
        empty={{
          icon: <PackageX />,
          title: search || by ? 'No customers match' : 'No cancelled orders',
          body:
            search || by
              ? 'Try another search or choose Everyone.'
              : 'Customers appear here when an order of theirs is cancelled.',
        }}
      />
    </>
  );
}
