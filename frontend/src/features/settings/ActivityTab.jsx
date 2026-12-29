import { History } from 'lucide-react';
import { useState } from 'react';
import { useBusiness } from '../../app/businessContext.js';
import { formatDate } from '../../shared/lib/format.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Button } from '../../shared/ui/Button.jsx';
import { Card, CardHeader } from '../../shared/ui/Card.jsx';
import { Select } from '../../shared/ui/form.jsx';
import { Pagination } from '../../shared/ui/Pagination.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { listAudit } from '../operations/operationsApi.js';

const AREAS = [
  ['', 'Everything'],
  ['order', 'Orders'],
  ['product', 'Products'],
  ['customer', 'Customers'],
  ['expense', 'Expenses'],
  ['storefront', 'Online store'],
  ['business', 'Business'],
  ['member', 'Team'],
  ['export', 'Downloads'],
];

const ACTIONS = {
  'order.created': 'Order created',
  'order.status_changed': 'Order status changed',
  'order.payment_status_changed': 'Payment recorded',
  'order.delivery_updated': 'Delivery details changed',
  'order.request_created': 'Customer request received',
  'order.request_withdrawn': 'Customer withdrew a request',
  'order.request_decided': 'Customer request answered',
  'order.refund_recorded': 'Part refund recorded',
  'product.created': 'Product added',
  'product.updated': 'Product edited',
  'inventory.adjusted': 'Stock adjusted',
  'customer.created': 'Customer added',
  'customer.updated': 'Customer edited',
  'expense.created': 'Expense added',
  'expense.updated': 'Expense edited',
  'expense.deleted': 'Expense deleted',
  'storefront.created': 'Store created',
  'storefront.updated': 'Store settings saved',
  'storefront.product_updated': 'Store product changed',
  'business.created': 'Business created',
  'business.updated': 'Business details saved',
  'member.invited': 'Teammate invited',
  'member.joined': 'Teammate joined',
  'member.removed': 'Teammate removed',
  'member.role_changed': 'Role changed',
  'ai.settings_updated': 'AI settings saved',
  'data.exported': 'Data downloaded',
};
const PAYMENT_ACTIONS = {
  paid: 'Payment recorded',
  void: 'Payment voided',
  refunded: 'Refund recorded',
};
const describe = (action, metadata) =>
  (action === 'order.payment_status_changed' && PAYMENT_ACTIONS[metadata?.paymentStatus]) ||
  (ACTIONS[action] ?? action.replace(/[._]/g, ' ').replace(/^./, (c) => c.toUpperCase()));

function details(metadata) {
  if (!metadata) return null;
  return Object.entries(metadata)
    .map(([key, value]) => `${key.replace(/([A-Z])/g, ' $1').toLowerCase()}: ${String(value)}`)
    .join(' · ');
}

/** Owner-only, read-only record of changes in this business. Nothing here can be edited. */
export function ActivityTab() {
  const { business } = useBusiness();
  const [area, setArea] = useState('');
  const [page, setPage] = useState(1);
  const log = useResource(`audit:${business.id}:${area}:${page}`, (s) =>
    listAudit(business.id, s, { resourceType: area, page: page === 1 ? undefined : page }),
  );
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title="Activity"
        desc="Who changed what, newest first. Entries can't be edited or deleted."
        action={
          <Select
            aria-label="Show activity for"
            className="w-44"
            value={area}
            onChange={(e) => {
              setArea(e.target.value);
              setPage(1);
            }}
          >
            {AREAS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        }
      />
      {log.status === 'loading' && <Skeleton className="m-5 h-40" />}
      {log.status === 'error' && (
        <ErrorState
          body="Activity couldn't be loaded."
          action={<Button onClick={log.reload}>Try again</Button>}
        />
      )}
      {log.status === 'ready' && log.data.items.length === 0 && (
        <EmptyState
          icon={<History />}
          title="No activity here yet"
          body="Changes to orders, products, the store and the team are recorded here."
        />
      )}
      {log.status === 'ready' && log.data.items.length > 0 && (
        <>
          <ol className="divide-y divide-line text-[13px]">
            {log.data.items.map((item) => (
              <li key={item.id} className="grid gap-0.5 px-5 py-3 sm:grid-cols-[9.5rem_1fr]">
                <span className="text-xs text-muted">{formatDate(item.at, true)}</span>
                <span>
                  <span className="font-medium">{describe(item.action, item.metadata)}</span>
                  {item.resourceId && (
                    <span className="text-muted">
                      {' '}
                      · {item.resourceType} #{item.resourceId}
                    </span>
                  )}
                  <span className="text-muted">
                    {' '}
                    · {item.actorName ?? 'Store shopper or system'}
                  </span>
                  {details(item.metadata) && (
                    <span className="block text-xs break-words text-muted">
                      {details(item.metadata)}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ol>
          <Pagination
            page={page}
            pageSize={log.data.pageSize}
            total={log.data.total}
            onPage={setPage}
            noun="entries"
          />
        </>
      )}
    </Card>
  );
}
