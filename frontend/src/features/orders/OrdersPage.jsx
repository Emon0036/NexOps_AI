import { useSearchParams, Link } from 'react-router';
import { RETURN_REASON_LABEL } from './returnReasons.js';
import { RefreshCw, ShoppingCart } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useBusiness } from '../../app/businessContext.js';
import { formatDate } from '../../shared/lib/format.js';
import { formatMoney } from '../../shared/lib/money.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Button } from '../../shared/ui/Button.jsx';
import { Card, PageHeader } from '../../shared/ui/Card.jsx';
import { SearchInput, Select } from '../../shared/ui/form.jsx';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { OrderStatusBadge, PaymentBadge, SourceLabel } from '../../shared/ui/statusBadges.jsx';
import { Tabs } from '../../shared/ui/Tabs.jsx';
import { td, th, tr } from '../../shared/ui/table.js';
import { getOrderFilters, listFulfillment, listOrders } from '../operations/operationsApi.js';
import { OrderDetail } from './OrderDetail.jsx';
import { SuppliedLines } from './SuppliedLines.jsx';
import { useOrderUpdates } from './useOrderUpdates.js';

const SOURCE_TABS = [
  { value: '', label: 'All orders' },
  { value: 'storefront', label: 'Storefront' },
  { value: 'manual', label: 'Manual' },
  { value: 'external', label: 'External' },
];
/** Not an order source: lines this business stocks on another store's orders. */
const SUPPLIED = { value: 'supplied', label: 'For other stores' };
const STATUSES = [
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
  'returned',
];
const PAYMENTS = [
  ['pending', 'Awaiting payment'],
  ['paid', 'Paid'],
  ['void', 'Void'],
  ['refunded', 'Refunded'],
];

const SCOPE_NAME = {
  eligible: 'Eligible',
  paid: 'Paid',
  unpaid: 'Unpaid',
  cod_due: 'Cash on delivery to collect:',
  discounted: 'Discounted',
  returned: 'Returned or partly returned',
  refunded: 'Refunded or partly refunded',
};
const FULFILLMENT = [
  ['own', 'Own stock only'],
  ['shared', "With another store's stock"],
  ['to_pack', 'Waiting to be packed'],
];
const DELIVERY = [
  ['standard', 'Standard delivery'],
  ['express', 'Express delivery'],
  ['pickup', 'Store pickup'],
];

export default function OrdersPage() {
  const { business, role } = useBusiness();
  const [params, setParams] = useSearchParams();
  const source = params.get('source') || '';
  const {
    from,
    to,
    scope,
    status,
    paymentStatus,
    customerId,
    search,
    referral,
    promotionId,
    productId,
    returnReason,
    category,
    fulfillment,
    deliveryKind,
    request,
  } = Object.fromEntries(params);
  const [searchText, setSearchText] = useState(search ?? '');
  const setFilter = (name, value) => {
    if (value) params.set(name, value);
    else params.delete(name);
    params.delete('page');
    setParams(params);
  };
  const filtered = Boolean(
    from ||
    scope ||
    status ||
    paymentStatus ||
    customerId ||
    search ||
    referral ||
    promotionId ||
    productId ||
    returnReason ||
    category ||
    fulfillment ||
    deliveryKind ||
    request,
  );
  const page = Number(params.get('page') || 1);
  const [openId, setOpenId] = useState(null);
  const showSupplied = source === SUPPLIED.value;
  // Most businesses supply nothing to another store, so the tab appears only when it has content.
  const supplied = useResource(`supplies:${business.id}`, (s) =>
    listFulfillment(business.id, { state: 'all', pageSize: 1 }, s),
  );
  const tabs = showSupplied || supplied.data?.total > 0 ? [...SOURCE_TABS, SUPPLIED] : SOURCE_TABS;
  const ordersKey = showSupplied ? null : `orders:${business.id}:${source}:${params}`;
  const resource = useResource(ordersKey, (s) =>
    listOrders(business.id, s, {
      source,
      from,
      to,
      scope,
      status,
      paymentStatus,
      customerId,
      search,
      referral,
      promotionId,
      productId,
      returnReason,
      category,
      fulfillment,
      deliveryKind,
      request,
      page: page === 1 ? undefined : page,
    }),
  );
  const filters = useResource(`order-filters:${business.id}`, (s) =>
    getOrderFilters(business.id, s),
  );
  const { pages = [], categories = [], stores = [], openRequests = 0 } = filters.data ?? {};
  const pageName = pages.find((p) => p.id === referral)?.name;
  const canWrite = ['owner', 'manager'].includes(role);
  const { reload: reloadOrders } = resource;
  const { reload: reloadFilters } = filters;
  const reload = useCallback(() => {
    reloadOrders();
    reloadFilters();
  }, [reloadOrders, reloadFilters]);

  // New store orders appear as they arrive, and at the latest when the page regains focus.
  useOrderUpdates(business.id, reload);
  useEffect(() => {
    const onFocus = () => reload();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [reload]);

  return (
    <>
      <PageHeader
        title="Orders"
        desc="Storefront, connected store and manual orders."
        actions={
          <Button variant="secondary" onClick={reload}>
            <RefreshCw aria-hidden="true" />
            Refresh
          </Button>
        }
      />
      {filtered && (
        <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
          <span>
            {from && `${from} – ${to} · Asia/Dhaka · `}
            {SCOPE_NAME[scope] ?? 'Matching'} orders
            {customerId && ' for one customer'}
            {referral &&
              (referral === 'none'
                ? ' without a Page link'
                : ` from the Page ${pageName ?? 'you chose'}`)}
            {category && ` in ${category}`}
            {fulfillment &&
              `, ${FULFILLMENT.find(([value]) => value === fulfillment)?.[1].toLowerCase()}`}
            {deliveryKind &&
              `, ${DELIVERY.find(([value]) => value === deliveryKind)?.[1].toLowerCase()}`}
            {request && ' with a request to answer'}
            {promotionId && ' that used one offer'}
            {productId && ' with one product'}
            {returnReason &&
              `, reason: ${(RETURN_REASON_LABEL[returnReason] ?? returnReason).toLowerCase()}`}
          </span>
          {resource.data && (
            <strong>
              {resource.data.total} {resource.data.total === 1 ? 'order' : 'orders'} ·{' '}
              {resource.data.orderValue === null
                ? 'Mixed currencies'
                : formatMoney(
                    resource.data.orderValue,
                    resource.data.currency || business.currency,
                  )}
            </strong>
          )}
          <Link className="text-primary" to="?">
            Clear filters
          </Link>
        </div>
      )}
      {openRequests > 0 && request !== 'open' && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-ui bg-warning-subtle px-4 py-3 text-[13px]">
          <p>
            {openRequests === 1
              ? '1 cancellation or return request needs you.'
              : `${openRequests} cancellation or return requests need you.`}
          </p>
          <Button size="sm" onClick={() => setParams({ request: 'open' })}>
            Show {openRequests === 1 ? 'the order' : 'these orders'}
          </Button>
        </div>
      )}
      <Tabs
        value={source}
        onChange={(value) => {
          if (value) params.set('source', value);
          else params.delete('source');
          params.delete('page');
          setParams(params);
        }}
        options={tabs}
        label="Order source"
        className="mb-3"
      />
      {showSupplied ? (
        <SuppliedLines businessId={business.id} canWrite={canWrite} stores={stores} />
      ) : (
        <>
          <form
            role="search"
            className="mb-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_11rem_11rem]"
            onSubmit={(e) => {
              e.preventDefault();
              setFilter('search', searchText.trim());
            }}
          >
            <SearchInput
              value={searchText}
              onChange={(value) => {
                setSearchText(value);
                if (!value) setFilter('search', '');
              }}
              label="Search orders"
              placeholder="Order number or customer name"
            />
            <Select
              aria-label="Order status"
              value={status ?? ''}
              onChange={(e) => setFilter('status', e.target.value)}
            >
              <option value="">Any status</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s.charAt(0).toUpperCase() + s.slice(1)}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Payment"
              value={paymentStatus ?? ''}
              onChange={(e) => setFilter('paymentStatus', e.target.value)}
            >
              <option value="">Any payment</option>
              {PAYMENTS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </form>
          <details
            className="mb-4"
            open={Boolean(referral || category || fulfillment || deliveryKind)}
          >
            <summary className="w-fit cursor-pointer py-1 text-[13px] font-medium text-primary">
              More filters
            </summary>
            <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {[
                [
                  'Page the shopper came from',
                  'referral',
                  referral,
                  'Any source Page',
                  [
                    ...pages.map((p) => [p.id, p.connected ? p.name : `${p.name} (disconnected)`]),
                    ['none', 'No Page link'],
                  ],
                ],
                [
                  'Product category',
                  'category',
                  category,
                  'Any category',
                  categories.map((c) => [c, c]),
                ],
                ['Fulfillment', 'fulfillment', fulfillment, 'Any fulfillment', FULFILLMENT],
                ['Delivery type', 'deliveryKind', deliveryKind, 'Any delivery', DELIVERY],
              ].map(([label, name, value, any, options]) => (
                <Select
                  key={name}
                  aria-label={label}
                  value={value ?? ''}
                  onChange={(e) => setFilter(name, e.target.value)}
                >
                  <option value="">{any}</option>
                  {options.map(([id, text]) => (
                    <option key={id} value={id}>
                      {text}
                    </option>
                  ))}
                </Select>
              ))}
            </div>
          </details>
          {resource.status === 'loading' && (
            <Card>
              <Skeleton className="m-5 h-48" />
            </Card>
          )}
          {resource.status === 'error' && (
            <Card>
              <ErrorState
                body="Orders couldn't be loaded."
                action={<Button onClick={reload}>Try again</Button>}
              />
            </Card>
          )}
          {resource.status === 'ready' && resource.data.items.length === 0 && (
            <Card>
              <EmptyState
                icon={<ShoppingCart />}
                title={filtered ? 'No orders match these filters' : 'No orders yet'}
                body={
                  filtered
                    ? 'Try another status or payment, or clear the filters.'
                    : source === 'storefront'
                      ? 'Orders placed in your online store will appear here.'
                      : 'Orders created in this workspace will appear here.'
                }
                action={
                  filtered ? (
                    <Button
                      onClick={() => {
                        setSearchText('');
                        setParams(source ? { source } : {});
                      }}
                    >
                      Clear filters
                    </Button>
                  ) : null
                }
              />
            </Card>
          )}
          {resource.status === 'ready' && resource.data.items.length > 0 && (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className={th}>Order</th>
                      <th className={th}>Customer</th>
                      <th className={th}>Source</th>
                      <th className={th}>Date</th>
                      <th className={th}>Payment</th>
                      <th className={th}>Status</th>
                      <th className={`${th} text-right`}>Total</th>
                      <th className={th}>
                        <span className="sr-only">Details</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {resource.data.items.map((o) => (
                      <tr key={o.id} className={tr}>
                        <td className={td}>
                          <span className="font-medium whitespace-nowrap">{o.orderNumber}</span>
                        </td>
                        <td className={td}>{o.customerName || o.customerId}</td>
                        <td className={td}>
                          <SourceLabel source={o.source} />
                        </td>
                        <td className={`${td} whitespace-nowrap`}>
                          {formatDate(o.createdAt, true)}
                        </td>
                        <td className={td}>
                          <PaymentBadge payment={o.paymentStatus} />
                        </td>
                        <td className={td}>
                          <OrderStatusBadge status={o.status} />
                          {o.openRequest && (
                            <span className="mt-1 block text-xs whitespace-nowrap text-warning">
                              {o.openRequest === 'cancel' ? 'Wants to cancel' : 'Return request'}
                            </span>
                          )}
                        </td>
                        <td className={`${td} text-right whitespace-nowrap`}>
                          {formatMoney(o.total, o.currency)}
                        </td>
                        <td className={td}>
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => setOpenId(o.id)}
                            aria-label={`View order ${o.orderNumber}`}
                          >
                            View
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          {resource.data?.total > resource.data?.pageSize && (
            <div className="mt-3 flex gap-2">
              {[-1, 1].map((step) => (
                <Button
                  key={step}
                  disabled={
                    step === -1 ? page <= 1 : page * resource.data.pageSize >= resource.data.total
                  }
                  onClick={() => {
                    params.set('page', String(page + step));
                    setParams(params);
                  }}
                >
                  {step === -1 ? 'Previous' : 'Next'}
                </Button>
              ))}
            </div>
          )}
        </>
      )}
      {openId && (
        <OrderDetail
          businessId={business.id}
          orderId={openId}
          canWrite={canWrite}
          onClose={() => setOpenId(null)}
          onChanged={reload}
        />
      )}
    </>
  );
}
