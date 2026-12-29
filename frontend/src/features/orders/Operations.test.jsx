import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi } from '../../test/mockApi.js';
import { renderRoute } from '../../test/renderRoute.jsx';

// Commerce E07: payment records, manual delivery, timeline, returns, filters, customer history,
// analytics definitions and the owner activity log. Synthetic data only.

const baseOrder = {
  id: '900',
  orderNumber: 'NX-E07',
  customerId: '44',
  customerName: 'Demo Buyer',
  status: 'delivered',
  paymentStatus: 'pending',
  paymentMethod: 'COD',
  source: 'storefront',
  subtotal: '1850.00',
  discount: '0.00',
  deliveryFee: '80.00',
  total: '1930.00',
  currency: 'BDT',
  shipping: null,
  deliveryLabel: 'Inside Dhaka',
  customerNote: null,
  courierName: null,
  trackingCode: null,
  paidAt: null,
  refundedAt: null,
  createdAt: '2026-12-17T10:00:00.000Z',
  updatedAt: '2026-12-17T10:00:00.000Z',
  items: [
    {
      id: '1',
      productId: '7',
      productName: 'Rose Mist',
      productSku: 'ELR-ROSE',
      quantity: 1,
      unitPrice: '1850.00',
      lineTotal: '1850.00',
    },
  ],
  timeline: [
    { id: 'placed', kind: 'placed', to: 'storefront', at: '2026-12-17T10:00:00.000Z' },
    {
      id: '5',
      kind: 'status',
      from: 'shipped',
      to: 'delivered',
      restocked: null,
      note: null,
      actorName: 'Demo Owner',
      at: '2026-12-17T12:00:00.000Z',
    },
  ],
};

function ordersApi(order, calls) {
  let current = order;
  return {
    'GET /businesses/101/orders': ({ searchParams }) => {
      calls.list.push(Object.fromEntries(searchParams));
      return [200, { items: [current], total: 1, page: 1, pageSize: 20 }];
    },
    'GET /businesses/101/orders/900': () => [200, { order: current }],
    'PATCH /businesses/101/orders/900/payment-status': ({ body }) => {
      calls.payment.push(body);
      current = { ...current, paymentStatus: body.paymentStatus, paidAt: '2026-12-17T13:00:00Z' };
      return [200, { order: current }];
    },
    'PATCH /businesses/101/orders/900/delivery': ({ body }) => {
      calls.delivery.push(body);
      current = { ...current, ...body };
      return [200, { order: current }];
    },
    'PATCH /businesses/101/orders/900/status': ({ body }) => {
      calls.status.push(body);
      current = { ...current, status: body.status, paymentStatus: 'paid' };
      return [200, { order: current }];
    },
  };
}

async function openOrder(user) {
  const row = (await screen.findByText('NX-E07')).closest('tr');
  await user.click(within(row).getByRole('button', { name: 'View order NX-E07' }));
  return screen.findByRole('dialog', { name: 'Order NX-E07' });
}

describe('order operations', () => {
  it('records a payment only after confirmation, with a reference, and shows the history', async () => {
    const calls = { list: [], payment: [], delivery: [], status: [] };
    mockApi({ routes: ordersApi(baseOrder, calls) });
    const user = userEvent.setup();
    renderRoute('/app/101/orders');
    const dialog = await openOrder(user);

    const history = within(dialog).getByRole('list', { name: 'Order history' });
    expect(within(history).getByText('Order placed by online store')).toBeInTheDocument();
    expect(within(history).getByText('Marked delivered')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Record payment received' }));
    expect(within(dialog).getByText(/does not collect or move money/)).toBeInTheDocument();
    expect(calls.payment).toEqual([]);
    await user.type(within(dialog).getByLabelText(/Reference/), 'Cash from rider');
    await user.click(within(dialog).getByRole('button', { name: 'Record payment received' }));
    await waitFor(() =>
      expect(calls.payment).toEqual([{ paymentStatus: 'paid', note: 'Cash from rider' }]),
    );
    expect(await within(dialog).findByText(/received/)).toBeInTheDocument();
  });

  it('saves manual delivery details and asks whether a return goes back into stock', async () => {
    const calls = { list: [], payment: [], delivery: [], status: [] };
    mockApi({ routes: ordersApi({ ...baseOrder, paymentStatus: 'paid' }, calls) });
    const user = userEvent.setup();
    renderRoute('/app/101/orders');
    const dialog = await openOrder(user);

    const save = within(dialog).getByRole('button', { name: 'Save delivery details' });
    expect(save).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/Courier or rider/), 'Own rider');
    await user.type(within(dialog).getByLabelText(/Tracking code/), 'ELR-1');
    await user.click(save);
    await waitFor(() =>
      expect(calls.delivery).toEqual([{ courierName: 'Own rider', trackingCode: 'ELR-1' }]),
    );

    await user.click(within(dialog).getByRole('button', { name: 'Mark returned' }));
    const restock = within(dialog).getByRole('checkbox', { name: 'Put the items back into stock' });
    expect(restock).toBeChecked();
    await user.click(restock);
    await user.selectOptions(within(dialog).getByLabelText(/Why did it come back/), 'damaged');
    await user.type(within(dialog).getByLabelText(/^Note/), 'Broken bottle');
    await user.click(within(dialog).getByRole('button', { name: 'Mark returned' }));
    await waitFor(() =>
      expect(calls.status).toEqual([
        { status: 'returned', restock: false, returnReason: 'damaged', note: 'Broken bottle' },
      ]),
    );
    // Paid and now returned: the refund can be recorded, never sent.
    expect(
      await within(dialog).findByRole('button', { name: 'Record refund' }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/Record the refund once the money is returned/)).toBeVisible();
  });

  it('filters orders by status, payment and search through the URL', async () => {
    const calls = { list: [], payment: [], delivery: [], status: [] };
    mockApi({ routes: ordersApi(baseOrder, calls) });
    const user = userEvent.setup();
    const { router } = renderRoute('/app/101/orders');
    await screen.findByText('NX-E07');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Payment' }), 'pending');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Order status' }), 'shipped');
    await user.type(screen.getByRole('searchbox', { name: 'Search orders' }), 'NX-E{Enter}');
    await waitFor(() =>
      expect(calls.list.at(-1)).toEqual({
        paymentStatus: 'pending',
        status: 'shipped',
        search: 'NX-E',
      }),
    );
    expect(router.state.location.search).toContain('paymentStatus=pending');
  });
});

describe('customer requests and part refunds', () => {
  const request = {
    id: '3',
    kind: 'return',
    status: 'open',
    reason: 'size_or_fit',
    note: 'Too small',
    decisionNote: null,
    createdAt: '2026-12-18T10:00:00.000Z',
    decidedAt: null,
    decidedBy: null,
    items: [{ itemId: '1', name: 'Rose Mist', quantity: 1 }],
  };

  it('answers a return, records the items on the request only, and records money apart', async () => {
    const sent = [];
    let current = {
      ...baseOrder,
      paymentStatus: 'paid',
      refundedAmount: '100.00',
      openRequest: 'return',
      items: [{ ...baseOrder.items[0], quantity: 2, returnedQuantity: 0 }],
      requests: [request],
    };
    const update = (name, change) => (req) => {
      sent.push([name, req.body]);
      current = { ...current, ...change };
      return [200, { order: current }];
    };
    const path = '/businesses/101/orders/900';
    mockApi({
      routes: {
        'GET /businesses/101/order-filters': () => [
          200,
          {
            pages: [{ id: '9', name: 'Elora Page', connected: false }],
            categories: ['Perfume'],
            stores: [],
            openRequests: 1,
          },
        ],
        'GET /businesses/101/orders': () => [
          200,
          { items: [current], total: 1, page: 1, pageSize: 20 },
        ],
        [`GET ${path}`]: () => [200, { order: current }],
        [`POST ${path}/requests/3/decision`]: update('decision', {
          requests: [{ ...request, status: 'approved' }],
        }),
        [`POST ${path}/requests/3/received`]: update('received', {
          requests: [{ ...request, status: 'received' }],
        }),
        [`POST ${path}/refunds`]: update('refund', { refundedAmount: '350.00' }),
      },
    });
    const user = userEvent.setup();
    const { router } = renderRoute('/app/101/orders');
    expect(
      await screen.findByText('1 cancellation or return request needs you.'),
    ).toBeInTheDocument();
    await user.click(screen.getByText('More filters'));
    await user.selectOptions(screen.getByLabelText('Page the shopper came from'), '9');
    expect(screen.getByRole('option', { name: 'Elora Page (disconnected)' })).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.search).toContain('referral=9'));

    const dialog = await openOrder(user);
    expect(within(dialog).getByText('“Too small”')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Approve return' }));
    expect(sent).toEqual([]); // nothing happens before the second press
    await user.type(within(dialog).getByLabelText(/Message to the customer/), 'Bring it back');
    await user.click(within(dialog).getByRole('button', { name: 'Approve return' }));
    await user.click(await within(dialog).findByRole('button', { name: 'Record items received' }));
    expect(
      within(dialog).queryByRole('button', { name: 'Record returned items' }),
    ).not.toBeInTheDocument();
    await user.click(
      within(dialog).getByRole('checkbox', { name: 'Put these items back into stock' }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Record items received' }));
    await within(dialog).findByText('Items received');

    await user.click(within(dialog).getByRole('button', { name: 'Record a part refund' }));
    const save = within(dialog).getByRole('button', { name: 'Save part refund' });
    const amount = within(dialog).getByLabelText('Amount given back');
    await user.type(amount, '1830');
    expect(save).toBeDisabled(); // the rest of the order: cancel or return it instead
    await user.clear(amount);
    await user.type(amount, '250');
    await user.click(save);
    await waitFor(() =>
      expect(sent).toEqual([
        ['decision', { decision: 'approved', note: 'Bring it back' }],
        ['received', { restock: false, note: null }],
        ['refund', { refundedTotal: '350.00', note: null }],
      ]),
    );
  });
});

describe('customer history', () => {
  it('shows totals and latest orders for one customer', async () => {
    const erased = [];
    const customer = {
      id: '44',
      name: 'Demo Buyer',
      phone: '01000000001',
      email: null,
      city: 'Dhaka',
      area: null,
      notes: null,
      status: 'returning',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
    mockApi({
      routes: {
        'GET /businesses/101/customers': () => [
          200,
          { items: [customer], total: 1, page: 1, pageSize: 20 },
        ],
        'POST /businesses/101/customers/44/erase': ({ body }) => {
          erased.push(body);
          return [200, { customer: { ...customer, name: 'Erased customer #44' } }];
        },
        'GET /businesses/101/customers/44/orders-summary': () => [
          200,
          {
            summary: {
              orders: 3,
              eligibleOrders: 2,
              eligibleValue: '3860.00',
              paidValue: '1930.00',
              currency: 'BDT',
              firstOrderAt: '2026-12-01T00:00:00.000Z',
              lastOrderAt: '2026-12-17T10:00:00.000Z',
            },
          },
        ],
        'GET /businesses/101/orders': ({ searchParams }) => [
          200,
          {
            items: searchParams.get('customerId') === '44' ? [baseOrder] : [],
            total: 1,
            page: 1,
            pageSize: 5,
          },
        ],
      },
    });
    const user = userEvent.setup();
    renderRoute('/app/101/customers');
    await user.click(await screen.findByRole('button', { name: 'View Demo Buyer' }));
    const dialog = await screen.findByRole('dialog', { name: 'Demo Buyer' });
    expect(await within(dialog).findByText('৳3,860')).toBeInTheDocument();
    // Paid value and the order total of the one paid order.
    expect(within(dialog).getAllByText('৳1,930')).toHaveLength(2);
    expect(within(dialog).getByText('NX-E07')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'View all 3 orders' })).toHaveAttribute(
      'href',
      '/app/101/orders?customerId=44',
    );

    // Owners can erase personal details after typing the confirmation word.
    await user.click(within(dialog).getByRole('button', { name: 'Erase personal details' }));
    const confirm = within(dialog).getByRole('button', { name: 'Erase details' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Type ERASE to confirm'), 'ERASE');
    await user.click(confirm);
    await waitFor(() => expect(erased).toEqual([{ confirm: 'ERASE' }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

const analytics = {
  range: { from: '2026-11-18', to: '2026-12-17', timezone: 'Asia/Dhaka' },
  currency: 'BDT',
  revenue: '1930.00',
  orders: 3,
  expenses: '3700.00',
  customers: 5,
  totals: {
    placed: 5,
    eligible: 3,
    orderValue: '5190.00',
    paidRevenue: '1930.00',
    paidOrders: 1,
    awaitingPayment: { orders: 2, value: '3260.00' },
    refunded: { orders: 1, value: '3700.00' },
    cancelled: 1,
    returned: 1,
  },
  finance: { expenses: '3700.00', cogs: '900.00', profit: '-2670.00' },
  bySource: [
    { source: 'manual', placed: 1, eligible: 0, orderValue: '0.00', paidRevenue: '0.00' },
    {
      source: 'storefront',
      placed: 4,
      eligible: 3,
      orderValue: '5190.00',
      paidRevenue: '1930.00',
    },
  ],
  buyers: { buyers: 3, repeatBuyers: 0, newCustomers: 5 },
  topProducts: [{ name: 'Rose Mist', units: 2 }],
  definitions: {
    paidRevenue:
      'Eligible orders that staff marked paid. Cash on delivery counts only after it is marked paid.',
    profit:
      'Paid revenue − cost of goods − expenses dated in the period. An estimate, not accounts.',
  },
};

describe('analytics', () => {
  it('separates paid revenue from cash still to collect and explains the numbers', async () => {
    const ranges = [];
    mockApi({
      routes: {
        'GET /businesses/101/analytics': ({ searchParams }) => {
          ranges.push(Object.fromEntries(searchParams));
          return [200, analytics];
        },
      },
    });
    const user = userEvent.setup();
    renderRoute('/app/101/analytics');
    expect(await screen.findByText('Paid revenue', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText('৳3,260')).toBeInTheDocument();
    expect(screen.getByText('Estimated profit', { selector: 'dt.text-xs' })).toBeInTheDocument();
    expect(screen.getByText('-৳2,670')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '1 paid order' })).toHaveAttribute(
      'href',
      expect.stringContaining('scope=paid'),
    );
    await user.click(screen.getByText('How these numbers are calculated'));
    expect(screen.getByText(/Cash on delivery counts only after it is marked paid/)).toBeVisible();

    await user.click(screen.getByRole('tab', { name: 'Last 7 days' }));
    await waitFor(() => expect(ranges).toHaveLength(2));
    expect(Date.parse(ranges[1].to) - Date.parse(ranges[1].from)).toBe(6 * 86400000);
  });

  it('shows viewers totals without cost or profit and without order links', async () => {
    mockApi({
      routes: {
        'GET /businesses/103/analytics': () => [
          200,
          { ...analytics, finance: null, definitions: { paidRevenue: 'x' } },
        ],
      },
    });
    renderRoute('/app/103/analytics');
    expect(await screen.findByText('1 paid order')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '1 paid order' })).toBeNull();
    expect(screen.queryByText('Estimated profit')).toBeNull();
  });
});

describe('activity log', () => {
  it('lists who changed what for the owner', async () => {
    const queries = [];
    mockApi({
      routes: {
        'GET /businesses/101/audit': ({ searchParams }) => {
          queries.push(Object.fromEntries(searchParams));
          return [
            200,
            {
              items: [
                {
                  id: '9',
                  action: 'order.payment_status_changed',
                  resourceType: 'order',
                  resourceId: '900',
                  metadata: { from: 'pending', paymentStatus: 'paid' },
                  actorName: 'Demo Owner',
                  at: '2026-12-17T13:00:00.000Z',
                },
              ],
              total: 1,
              page: 1,
              pageSize: 50,
            },
          ];
        },
      },
    });
    const user = userEvent.setup();
    renderRoute('/app/101/settings');
    await user.click(await screen.findByRole('tab', { name: 'Activity' }));
    expect(await screen.findByText('Payment recorded')).toBeInTheDocument();
    expect(screen.getByText(/Demo Owner/)).toBeInTheDocument();
    expect(screen.getByText('from: pending · payment status: paid')).toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Show activity for' }), 'order');
    await waitFor(() => expect(queries.at(-1)).toEqual({ resourceType: 'order' }));
  });
});
