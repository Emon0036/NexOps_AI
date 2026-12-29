import { useState } from 'react';
import { formatDate } from '../../shared/lib/format.js';
import { formatMoney } from '../../shared/lib/money.js';
import { useResource } from '../../shared/lib/useResource.js';
import { Button } from '../../shared/ui/Button.jsx';
import { Modal } from '../../shared/ui/Dialog.jsx';
import { Field, Input, Select } from '../../shared/ui/form.jsx';
import { ErrorState, Skeleton } from '../../shared/ui/states.jsx';
import { OrderStatusBadge, PaymentBadge, SourceLabel } from '../../shared/ui/statusBadges.jsx';
import { useToast } from '../../shared/ui/Toast.jsx';
import { td, th, tr } from '../../shared/ui/table.js';
import { describeAuthError } from '../auth/authErrors.js';
import {
  changeOrderStatus,
  changePaymentStatus,
  decideRequest,
  getOrder,
  receiveRequestItems,
  recordRefund,
  returnOrderItems,
  updateDelivery,
} from '../operations/operationsApi.js';
import { optionText } from '../store/checkoutModel.js';
import { CustomerRequests } from './CustomerRequests.jsx';
import { PartRefund } from './PartRefund.jsx';
import { ReturnItems } from './ReturnItems.jsx';
import { RETURN_REASONS, RETURN_REASON_LABEL } from './returnReasons.js';

/** Allowed next statuses (mirrors the server's transition rules) with their action labels. */
const NEXT = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered', 'returned'],
  delivered: ['returned'],
};
const ACTION = {
  confirmed: 'Confirm order',
  processing: 'Mark packed',
  shipped: 'Mark shipped',
  delivered: 'Mark delivered',
  cancelled: 'Cancel order',
  returned: 'Mark returned',
};
const DONE = {
  confirmed: 'confirmed',
  processing: 'marked packed',
  shipped: 'marked shipped',
  delivered: 'marked delivered',
  cancelled: 'cancelled',
  returned: 'marked returned',
};
// Distinct from the status badges, so "Confirmed" appears once in the dialog.
const TIMELINE_STATUS = {
  confirmed: 'Order confirmed',
  processing: 'Marked packed',
  shipped: 'Marked shipped',
  delivered: 'Marked delivered',
  cancelled: 'Order cancelled',
  returned: 'Marked returned',
};
const NEEDS_CONFIRM = new Set(['cancelled', 'returned']);
const CLOSED = new Set(['cancelled', 'returned']);
const RETURNABLE = new Set(['shipped', 'delivered']);
const UNPAID = new Set(['pending', 'cod']);
const SOURCE_NAME = { storefront: 'online store', external: 'connected store', manual: 'staff' };
const PAYMENT_EVENT = {
  paid: 'Payment recorded as received',
  void: 'Payment voided, nothing to collect',
  refunded: 'Refund recorded',
  part_refund: 'Part refund recorded',
};

function describeEvent(event) {
  if (event.kind === 'placed') return `Order placed by ${SOURCE_NAME[event.to] ?? 'staff'}`;
  if (event.kind === 'payment') return PAYMENT_EVENT[event.to] ?? `Payment ${event.to}`;
  if (event.kind === 'delivery') return `Delivery details: ${event.note}`;
  if (event.kind === 'return')
    return event.restocked ? 'Items returned, back in stock' : 'Items returned, not restocked';
  const label = TIMELINE_STATUS[event.to] ?? event.to;
  if (event.restocked === true) return `${label}, items back in stock`;
  if (event.restocked === false) return `${label}, items not restocked`;
  return label;
}

function Timeline({ events, money }) {
  return (
    <ol aria-label="Order history" className="grid gap-3 border-l border-line pl-4">
      {events.map((event) => (
        <li key={event.id} className="relative">
          <span
            aria-hidden="true"
            className="absolute top-1.5 -left-[21px] size-2 rounded-full bg-primary"
          />
          <p className="font-medium">
            {describeEvent(event)}
            {event.amount && `: ${money(event.amount)}`}
          </p>
          <p className="text-xs text-muted">
            {formatDate(event.at, true)}
            {event.actorName ? ` · ${event.actorName}` : ''}
          </p>
          {event.returnReason && (
            <p className="mt-0.5 text-muted">Reason: {RETURN_REASON_LABEL[event.returnReason]}</p>
          )}
          {event.note && event.kind !== 'delivery' && (
            <p className="mt-0.5 text-muted">“{event.note}”</p>
          )}
        </li>
      ))}
    </ol>
  );
}

function DeliveryForm({ order, onSave, saving }) {
  const [form, setForm] = useState({
    courierName: order.courierName ?? '',
    trackingCode: order.trackingCode ?? '',
  });
  const dirty =
    form.courierName !== (order.courierName ?? '') ||
    form.trackingCode !== (order.trackingCode ?? '');
  return (
    <form
      className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          courierName: form.courierName.trim() || null,
          trackingCode: form.trackingCode.trim() || null,
        });
      }}
    >
      <Field label="Courier or rider" optional>
        {(ids) => (
          <Input
            {...ids}
            maxLength={60}
            value={form.courierName}
            placeholder="Own rider"
            onChange={(e) => setForm({ ...form, courierName: e.target.value })}
          />
        )}
      </Field>
      <Field label="Tracking code" optional>
        {(ids) => (
          <Input
            {...ids}
            maxLength={80}
            value={form.trackingCode}
            onChange={(e) => setForm({ ...form, trackingCode: e.target.value })}
          />
        )}
      </Field>
      <Button type="submit" variant="secondary" disabled={!dirty} loading={saving}>
        Save delivery details
      </Button>
    </form>
  );
}

export function OrderDetail({ businessId, orderId, canWrite, onClose, onChanged }) {
  const { toast } = useToast();
  const detail = useResource(`order:${businessId}:${orderId}`, (s) =>
    getOrder(businessId, orderId, s),
  );
  const [pending, setPending] = useState(null);
  const [confirming, setConfirming] = useState(null);
  const [note, setNote] = useState('');
  const [restock, setRestock] = useState(true);
  const [reason, setReason] = useState('');
  const [paymentStep, setPaymentStep] = useState(null);
  const [paymentNote, setPaymentNote] = useState('');
  const order = detail.data?.order;

  async function run(key, call, message) {
    setPending(key);
    try {
      const result = await call();
      detail.setData(result);
      onChanged();
      toast({ title: message(result.order) });
      setConfirming(null);
      setPaymentStep(null);
      setNote('');
      setReason('');
      setPaymentNote('');
    } catch (error) {
      toast({ title: describeAuthError(error).message, tone: 'error' });
    }
    setPending(null);
  }

  const change = (status) =>
    run(
      status,
      () =>
        changeOrderStatus(businessId, orderId, status, {
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(status === 'returned'
            ? { restock, ...(reason ? { returnReason: reason } : {}) }
            : {}),
        }),
      (o) => `Order ${o.orderNumber} ${DONE[status]}`,
    );
  const recordPayment = (paymentStatus) =>
    run(
      paymentStatus,
      () => changePaymentStatus(businessId, orderId, paymentStatus, paymentNote.trim() || null),
      () => (paymentStatus === 'paid' ? 'Payment recorded' : 'Refund recorded'),
    );
  const saveDelivery = (body) =>
    run(
      'delivery',
      () => updateDelivery(businessId, orderId, body),
      () => 'Delivery details saved',
    );

  const saveReturn = (body) =>
    run(
      'return',
      () => returnOrderItems(businessId, orderId, body),
      () => 'Return recorded',
    );

  const saveRefund = (body) =>
    run(
      'refund',
      () => recordRefund(businessId, orderId, body),
      () => 'Part refund recorded',
    );
  const decide = (id, body) =>
    run(
      `request-${id}`,
      () => decideRequest(businessId, orderId, id, body),
      () => (body.decision === 'approved' ? 'Request approved' : 'Request declined'),
    );
  const receive = (id, body) =>
    run(
      `request-${id}`,
      () => receiveRequestItems(businessId, orderId, id, body),
      () => 'Return recorded',
    );
  // Items of an approved return are recorded on the request, so they cannot be counted twice.
  const awaitingReturn = order?.requests?.some(
    (r) => r.kind === 'return' && r.status === 'approved',
  );

  const money = (amount) => formatMoney(amount, order?.currency);
  const footer =
    canWrite && order && NEXT[order.status] ? (
      confirming ? (
        <div className="grid w-full gap-3">
          <p className="text-[13px] text-muted">
            {confirming === 'cancelled'
              ? `${ACTION[confirming]}? Its items go back into stock.`
              : `${ACTION[confirming]}? Choose whether the items can be sold again.`}
            {UNPAID.has(order.paymentStatus) &&
              ' The payment is marked void because nothing will be collected.'}
          </p>
          {confirming === 'returned' && (
            <label className="flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                className="size-4 accent-[var(--c-primary)]"
                checked={restock}
                onChange={(e) => setRestock(e.target.checked)}
              />
              Put the items back into stock
            </label>
          )}
          {confirming === 'returned' && (
            <Field label="Why did it come back?" optional>
              {(ids) => (
                <Select {...ids} value={reason} onChange={(e) => setReason(e.target.value)}>
                  <option value="">Not recorded</option>
                  {RETURN_REASONS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          <Field label={confirming === 'returned' ? 'Note' : 'Reason'} optional>
            {(ids) => (
              <Input
                {...ids}
                maxLength={300}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirming(null)}>
              Keep order
            </Button>
            <Button
              variant="danger"
              loading={pending === confirming}
              onClick={() => change(confirming)}
            >
              {ACTION[confirming]}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex w-full flex-wrap justify-end gap-2">
          {[...NEXT[order.status]]
            .sort((a, b) => Number(NEEDS_CONFIRM.has(b)) - Number(NEEDS_CONFIRM.has(a)))
            .map((status) => (
              <Button
                key={status}
                variant={NEEDS_CONFIRM.has(status) ? 'ghost' : 'primary'}
                loading={pending === status}
                disabled={pending !== null}
                onClick={() => {
                  if (!NEEDS_CONFIRM.has(status)) return change(status);
                  setRestock(true);
                  setConfirming(status);
                }}
              >
                {ACTION[status]}
              </Button>
            ))}
        </div>
      )
    ) : null;

  // What staff can record about money. Nothing here moves money; it notes what happened.
  const paymentAction =
    canWrite && order
      ? UNPAID.has(order.paymentStatus) && !CLOSED.has(order.status)
        ? { status: 'paid', label: 'Record payment received' }
        : order.paymentStatus === 'paid' && CLOSED.has(order.status)
          ? { status: 'refunded', label: 'Record refund' }
          : null
      : null;

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={order ? `Order ${order.orderNumber}` : 'Order'}
      desc={order ? formatDate(order.createdAt, true) : undefined}
      footer={footer}
    >
      {detail.status === 'loading' && <Skeleton className="h-64" />}
      {detail.status === 'error' && (
        <ErrorState
          body="This order couldn't be loaded."
          action={<Button onClick={detail.reload}>Try again</Button>}
        />
      )}
      {order && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 text-[13px]">
          <div className="flex flex-wrap items-center gap-3">
            <OrderStatusBadge status={order.status} />
            <PaymentBadge payment={order.paymentStatus} />
            <span className="text-muted">{order.paymentMethod}</span>
            <SourceLabel source={order.source} />
            {order.referral && (
              <span className="text-muted">Came from the Page {order.referral}</span>
            )}
          </div>

          <CustomerRequests
            requests={order.requests}
            canWrite={canWrite}
            busy={pending}
            onDecide={decide}
            onReceive={receive}
          />

          <div className="grid gap-6 sm:grid-cols-2">
            <section>
              <h3 className="mb-1.5 font-bold">Customer</h3>
              <p>{order.shipping?.name ?? order.customerName}</p>
              {order.shipping?.phone && (
                <a className="text-primary hover:underline" href={`tel:${order.shipping.phone}`}>
                  {order.shipping.phone}
                </a>
              )}
              {order.shipping?.email && (
                <p className="break-all text-muted">{order.shipping.email}</p>
              )}
              {order.source === 'storefront' && (
                <p className="mt-1 text-muted">
                  {order.signedIn ? 'Signed-in customer' : 'Guest checkout'}
                </p>
              )}
            </section>
            {order.shipping && (
              <section>
                <h3 className="mb-1.5 font-bold">
                  {order.deliveryKind === 'pickup'
                    ? 'Store pickup, customer address'
                    : 'Deliver to'}
                </h3>
                <p className="whitespace-pre-line">{order.shipping.address}</p>
                <p className="text-muted">
                  {[order.shipping.area, order.shipping.city].filter(Boolean).join(', ')}
                </p>
                {order.deliveryLabel && <p className="mt-1">{order.deliveryLabel}</p>}
              </section>
            )}
          </div>
          {order.customerNote && (
            <section>
              <h3 className="mb-1.5 font-bold">Note from the customer</h3>
              <p className="whitespace-pre-line rounded-ui bg-surface-2 p-3">
                {order.customerNote}
              </p>
            </section>
          )}

          <section>
            <h3 className="mb-1.5 font-bold">Items</h3>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={th}>Product</th>
                    <th className={th}>Qty</th>
                    <th className={th}>Unit price</th>
                    <th className={`${th} text-right`}>Line total</th>
                  </tr>
                </thead>
                <tbody>
                  {order.items.map((item) => (
                    <tr key={item.id} className={tr}>
                      <td className={td}>
                        <span className="font-medium">{item.productName}</span>
                        {item.productSku && (
                          <span className="block text-xs text-muted">{item.productSku}</span>
                        )}
                        {optionText(item.options) && (
                          <span className="block text-xs text-muted">
                            {optionText(item.options)}
                          </span>
                        )}
                        {item.stockOwner && (
                          <span className="block text-xs text-muted">
                            Stock from {item.stockOwner}
                            {item.packedAt ? ', packed' : ', not packed yet'}
                          </span>
                        )}
                      </td>
                      <td className={td}>
                        {item.quantity}
                        {item.returnedQuantity > 0 && (
                          <span className="block text-xs text-muted">
                            {item.returnedQuantity} returned
                          </span>
                        )}
                      </td>
                      <td className={td}>{money(item.unitPrice)}</td>
                      <td className={`${td} text-right`}>{money(item.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <dl className="mt-3 ml-auto grid max-w-xs gap-1.5">
              <div className="flex justify-between">
                <dt className="text-muted">Subtotal</dt>
                <dd>{money(order.subtotal)}</dd>
              </div>
              {order.discount !== '0.00' && (
                <div className="flex justify-between">
                  <dt className="text-muted">Discount</dt>
                  <dd>−{money(order.discount)}</dd>
                </div>
              )}
              {order.promotions?.map((p) => (
                <div
                  key={`${p.name}:${p.code}`}
                  className="flex justify-between gap-3 text-xs text-muted"
                >
                  <dt className="min-w-0 break-words">
                    {p.name}
                    {p.code && ` (${p.code})`}
                  </dt>
                  <dd>{money(p.amount)}</dd>
                </div>
              ))}
              <div className="flex justify-between">
                <dt className="text-muted">Delivery</dt>
                <dd>{money(order.deliveryFee)}</dd>
              </div>
              <div className="flex justify-between border-t border-line pt-1.5 font-semibold">
                <dt>Total</dt>
                <dd>{money(order.total)}</dd>
              </div>
              {Number(order.refundedAmount ?? 0) > 0 && (
                <div className="flex justify-between">
                  <dt className="text-muted">Given back</dt>
                  <dd>{money(order.refundedAmount)}</dd>
                </div>
              )}
            </dl>
          </section>

          {canWrite && RETURNABLE.has(order.status) && !awaitingReturn && (
            <section aria-label="Returned items" className="-mt-3">
              <ReturnItems
                key={order.updatedAt + order.items.map((i) => i.returnedQuantity).join()}
                order={order}
                saving={pending === 'return'}
                onSave={saveReturn}
              />
            </section>
          )}

          <section aria-labelledby="order-payment">
            <h3 id="order-payment" className="mb-1.5 font-bold">
              Payment
            </h3>
            <p>
              {order.paymentMethod === 'COD' ? 'Cash on delivery' : order.paymentMethod}
              {' · '}
              <PaymentBadge payment={order.paymentStatus} />
              {order.paidAt && (
                <span className="text-muted"> · received {formatDate(order.paidAt, true)}</span>
              )}
              {order.refundedAt && (
                <span className="text-muted">
                  {order.paymentStatus === 'refunded' ? ' · refunded ' : ' · part refunded '}
                  {formatDate(order.refundedAt, true)}
                </span>
              )}
            </p>
            {order.paymentStatus === 'paid' && CLOSED.has(order.status) && (
              <p className="mt-1 text-warning">
                Payment was received for this {order.status} order. Record the refund once the money
                is returned.
              </p>
            )}
            {paymentAction &&
              (paymentStep ? (
                <div className="mt-3 grid gap-3 rounded-ui bg-surface-2 p-3">
                  <p className="text-muted">
                    {paymentStep === 'paid'
                      ? 'Record only money you have actually received. NexOps does not collect or move money.'
                      : 'Record the refund only after you returned the full amount. NexOps does not move money.'}
                  </p>
                  <Field label="Reference" optional hint="For example who collected it or how.">
                    {(ids) => (
                      <Input
                        {...ids}
                        maxLength={300}
                        value={paymentNote}
                        onChange={(e) => setPaymentNote(e.target.value)}
                      />
                    )}
                  </Field>
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button variant="ghost" onClick={() => setPaymentStep(null)}>
                      Not now
                    </Button>
                    <Button
                      variant="primary"
                      loading={pending === paymentStep}
                      onClick={() => recordPayment(paymentStep)}
                    >
                      {paymentAction.label}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  className="mt-2"
                  size="sm"
                  variant="secondary"
                  disabled={pending !== null}
                  onClick={() => setPaymentStep(paymentAction.status)}
                >
                  {paymentAction.label}
                </Button>
              ))}
            {canWrite && order.paymentStatus === 'paid' && !CLOSED.has(order.status) && (
              <PartRefund
                key={order.refundedAmount}
                order={order}
                money={money}
                saving={pending === 'refund'}
                onSave={saveRefund}
              />
            )}
          </section>

          {order.status !== 'cancelled' && (
            <section aria-labelledby="order-delivery">
              <h3 id="order-delivery" className="mb-1.5 font-bold">
                Delivery
              </h3>
              {canWrite ? (
                <DeliveryForm
                  key={`${order.courierName}|${order.trackingCode}`}
                  order={order}
                  saving={pending === 'delivery'}
                  onSave={saveDelivery}
                />
              ) : (
                <p>
                  {[order.courierName, order.trackingCode].filter(Boolean).join(' · ') ||
                    'No delivery details yet.'}
                </p>
              )}
              <p className="mt-1.5 text-xs text-muted">
                Shoppers see these details and status changes on their tracking page.
              </p>
            </section>
          )}

          <section aria-labelledby="order-history">
            <h3 id="order-history" className="mb-2 font-bold">
              History
            </h3>
            <Timeline events={order.timeline ?? []} money={money} />
          </section>
        </div>
      )}
    </Modal>
  );
}
