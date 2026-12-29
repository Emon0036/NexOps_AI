import { useState } from 'react';
import { Link } from 'react-router';
import { formatDate } from '../../shared/lib/format.js';
import { formatMoney } from '../../shared/lib/money.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Button } from '../../shared/ui/Button.jsx';
import { Modal } from '../../shared/ui/Dialog.jsx';
import { ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { OrderStatusBadge, PaymentBadge, SourceLabel } from '../../shared/ui/statusBadges.jsx';
import { td, th, tr } from '../../shared/ui/table.js';
import { Field, Input } from '../../shared/ui/form.jsx';
import { useToast } from '../../shared/ui/Toast.jsx';
import { describeAuthError } from '../auth/authErrors.js';
import { eraseCustomer, getCustomerHistory, listOrders } from '../operations/operationsApi.js';

const RECENT = 5;

/** One customer: contact details, order totals and their latest orders. */
export function CustomerDetail({ businessId, customer, onClose, canErase = false, onErased }) {
  const history = useResource(`customer-history:${businessId}:${customer.id}`, async (s) => {
    const [summary, orders] = await Promise.all([
      getCustomerHistory(businessId, customer.id, s),
      listOrders(businessId, s, { customerId: customer.id, pageSize: RECENT }),
    ]);
    return { ...summary, orders };
  });
  const data = history.data;
  const money = (value) =>
    value === null ? 'Mixed currencies' : formatMoney(value, data?.summary.currency ?? undefined);

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={customer.name}
      desc={[customer.phone, [customer.area, customer.city].filter(Boolean).join(', ')]
        .filter(Boolean)
        .join(' · ')}
    >
      {history.status === 'loading' && <Skeleton className="h-48" />}
      {history.status === 'error' && (
        <ErrorState
          body="This customer's orders couldn't be loaded."
          action={<Button onClick={history.reload}>Try again</Button>}
        />
      )}
      {data && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 text-[13px]">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-ui bg-surface-2 p-3">
              <dt className="text-muted">Orders</dt>
              <dd className="text-lg font-semibold">{data.summary.orders}</dd>
            </div>
            <div className="rounded-ui bg-surface-2 p-3">
              <dt className="text-muted">Order value</dt>
              <dd className="text-lg font-semibold">{money(data.summary.eligibleValue)}</dd>
            </div>
            <div className="rounded-ui bg-surface-2 p-3">
              <dt className="text-muted">Paid</dt>
              <dd className="text-lg font-semibold">{money(data.summary.paidValue)}</dd>
            </div>
            <div className="rounded-ui bg-surface-2 p-3">
              <dt className="text-muted">Last order</dt>
              <dd className="text-lg font-semibold">
                {data.summary.lastOrderAt ? formatDate(data.summary.lastOrderAt) : '—'}
              </dd>
            </div>
          </dl>
          <p className="text-xs text-muted">
            Order value leaves out cancelled, returned, void and refunded orders. Paid counts only
            orders marked paid; cash on delivery counts once it is collected and recorded.
          </p>
          {customer.notes && (
            <section>
              <h3 className="mb-1.5 font-bold">Notes</h3>
              <p className="whitespace-pre-line">{customer.notes}</p>
            </section>
          )}
          <section>
            <div className="mb-1.5 flex items-center justify-between gap-3">
              <h3 className="font-bold">Latest orders</h3>
              {data.summary.orders > 0 && (
                <Link
                  className="text-primary hover:underline"
                  to={`/app/${businessId}/orders?customerId=${customer.id}`}
                >
                  View all {data.summary.orders} {data.summary.orders === 1 ? 'order' : 'orders'}
                </Link>
              )}
            </div>
            {data.orders.items.length === 0 ? (
              <p className="text-muted">No orders yet. New orders for this customer show here.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className={th}>Order</th>
                      <th className={th}>Source</th>
                      <th className={th}>Date</th>
                      <th className={th}>Payment</th>
                      <th className={th}>Status</th>
                      <th className={`${th} text-right`}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.orders.items.map((o) => (
                      <tr key={o.id} className={tr}>
                        <td className={`${td} font-medium whitespace-nowrap`}>{o.orderNumber}</td>
                        <td className={td}>
                          <SourceLabel source={o.source} />
                        </td>
                        <td className={`${td} whitespace-nowrap`}>{formatDate(o.createdAt)}</td>
                        <td className={td}>
                          <PaymentBadge payment={o.paymentStatus} />
                        </td>
                        <td className={td}>
                          <OrderStatusBadge status={o.status} />
                        </td>
                        <td className={`${td} text-right whitespace-nowrap`}>
                          {formatMoney(o.total, o.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          {canErase && (
            <EraseSection businessId={businessId} customer={customer} onErased={onErased} />
          )}
        </div>
      )}
    </Modal>
  );
}

/**
 * Owner-only personal-data erasure. The server refuses while an order is in progress and keeps
 * order totals for the books; this asks for a typed confirmation first.
 */
function EraseSection({ businessId, customer, onErased }) {
  const { toast } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);

  async function erase() {
    setBusy(true);
    try {
      await eraseCustomer(businessId, customer.id);
      toast({ title: 'Personal details erased' });
      onErased?.();
    } catch (error) {
      toast({ title: describeAuthError(error).message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-ui border border-line p-3">
      <h3 className="font-bold">Erase personal details</h3>
      <p className="mt-1 text-muted">
        Removes this customer’s name, phone, email, area and notes, and the delivery address on
        their orders. Their store account, reviews, contact messages and newsletter sign-up are
        deleted too. Order totals stay for your records, and their order tracking link stops
        working. This can’t be undone.
      </p>
      {!confirming ? (
        <Button className="mt-3" variant="danger" onClick={() => setConfirming(true)}>
          Erase personal details
        </Button>
      ) : (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Field label="Type ERASE to confirm" className="min-w-48 flex-1">
            {(props) => (
              <Input
                {...props}
                value={typed}
                autoComplete="off"
                onChange={(event) => setTyped(event.target.value)}
              />
            )}
          </Field>
          <Button variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="danger" onClick={erase} disabled={typed !== 'ERASE' || busy}>
            {busy ? 'Erasing…' : 'Erase details'}
          </Button>
        </div>
      )}
    </section>
  );
}
