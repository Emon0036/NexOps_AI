import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockApi } from '../../test/mockApi.js';
import { renderRoute } from '../../test/renderRoute.jsx';

// Registered accounts, cancellations, sold and defective products, and downloads. Synthetic data.

const paged = (items, extra = {}) => [
  200,
  { items, total: items.length, page: 1, pageSize: 20, ...extra },
];
const account = {
  id: '5',
  name: 'Nadia Rahman',
  email: 'nadia@example.test',
  phone: '01711000111',
  status: 'active',
  emailConfirmed: true,
  registeredAt: '2025-03-05T10:00:00.000Z',
  lastSignInAt: null,
  orders: 3,
  cancelledOrders: 2,
};
const canceller = {
  customerId: '44',
  name: 'Nadia Rahman',
  phone: '01711000111',
  email: null,
  orders: 3,
  cancelled: 2,
  askedByCustomer: 1,
  lastReason: 'too_slow',
  value: '2160.00',
  currency: 'BDT',
  lastCancelledAt: '2026-12-20T10:00:00.000Z',
};

const saved = [];
beforeEach(() => {
  saved.length = 0;
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
    saved.push(this.download);
  });
});
afterEach(() => vi.restoreAllMocks());

describe('customer records', () => {
  it('lists registered accounts, searches them and downloads the file', async () => {
    const queries = [];
    const exports = [];
    mockApi({
      routes: {
        'GET /businesses/101/customer-accounts': ({ searchParams }) => {
          queries.push(Object.fromEntries(searchParams));
          return paged([account]);
        },
        'POST /businesses/101/exports/accounts': ({ body }) => {
          exports.push(body);
          return [200, {}];
        },
      },
    });
    const user = userEvent.setup();
    renderRoute('/app/101/customers?view=accounts');
    const row = (await screen.findByText('nadia@example.test')).closest('tr');
    expect(within(row).getByText('Confirmed')).toBeInTheDocument();
    expect(within(row).getByText('5 Mar 2025')).toBeInTheDocument();
    expect(within(row).getByText('3 (2 cancelled)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add customer' })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Search registered accounts'), 'nadia{Enter}');
    await waitFor(() => expect(queries.at(-1)).toEqual({ search: 'nadia', page: '1' }));

    await user.click(screen.getByRole('button', { name: 'Download Excel' }));
    expect(await screen.findByText('Download ready')).toBeInTheDocument();
    expect(exports).toEqual([{}]);
    expect(saved).toEqual([
      expect.stringMatching(/^dhaka-threads-accounts-\d{4}-\d\d-\d\d\.xlsx$/),
    ]);
  });

  it('keeps customer cancellations apart from the store’s own', async () => {
    const queries = [];
    mockApi({
      routes: {
        'GET /businesses/101/cancellations': ({ searchParams }) => {
          queries.push(Object.fromEntries(searchParams));
          return paged([canceller], {
            summary: { orders: 2, askedByCustomer: 1, value: '2160.00', currency: 'BDT' },
          });
        },
      },
    });
    const user = userEvent.setup();
    renderRoute('/app/101/customers?view=cancelled');
    const row = (await screen.findByText('2 of 3 orders')).closest('tr');
    expect(within(row).getByText('Delivery takes too long')).toBeInTheDocument();
    expect(
      within(row).getByRole('link', { name: 'Cancelled orders of Nadia Rahman' }),
    ).toHaveAttribute('href', '/app/101/orders?customerId=44&status=cancelled');
    expect(screen.getByText(/2 cancelled orders worth ৳2,160/)).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Customer asked' }));
    await waitFor(() => expect(queries.at(-1)).toMatchObject({ by: 'customer' }));
  });

  it('shows agents the customer list only, even from a copied address', async () => {
    mockApi({
      businesses: [{ id: '101', name: 'Dhaka Threads', role: 'agent' }],
      routes: { 'GET /businesses/101/customers': () => paged([]) },
    });
    renderRoute('/app/101/customers?view=accounts');
    expect(await screen.findByText('No customers yet')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Registered accounts' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download Excel' })).not.toBeInTheDocument();
  });

  it('says why when a file cannot be made', async () => {
    mockApi({
      routes: {
        'GET /businesses/101/customers': () => paged([]),
        'POST /businesses/101/exports/customers': () => [
          409,
          { error: { code: 'EXPORT_TOO_LARGE', message: 'There are too many rows for one file.' } },
        ],
      },
    });
    const user = userEvent.setup();
    renderRoute('/app/101/customers');
    await user.click(await screen.findByRole('button', { name: 'Download Excel' }));
    expect(await screen.findByText("The file couldn't be made")).toBeInTheDocument();
    expect(screen.getByText('There are too many rows for one file.')).toBeInTheDocument();
    expect(saved).toEqual([]);
  });
});

describe('product records', () => {
  it('shows sold and defective products for one period and downloads the same period', async () => {
    const bodies = [];
    const range = { from: '2026-11-01', to: '2026-11-30' };
    const seen = [];
    mockApi({
      routes: {
        'GET /businesses/101/sold-products': ({ searchParams }) => {
          seen.push(['sold', searchParams.get('from'), searchParams.get('to')]);
          return paged(
            [
              {
                productId: '7',
                name: 'Linen Shirt',
                sku: 'R-SHIRT',
                category: 'Shirts',
                units: 4,
                returned: 1,
                orders: 3,
                value: '4000.00',
                currency: 'BDT',
                lastSoldAt: '2026-11-20T10:00:00.000Z',
              },
            ],
            { range, summary: { units: 4, value: '4000.00', currency: 'BDT' } },
          );
        },
        'GET /businesses/101/defects': ({ searchParams }) => {
          seen.push(['defects', searchParams.get('from'), searchParams.get('to')]);
          return paged(
            [
              {
                id: 'returned-1-1',
                state: 'returned',
                at: '2026-11-21T10:00:00.000Z',
                units: 1,
                note: 'Torn sleeve',
                restocked: false,
                productId: '7',
                name: 'Linen Shirt',
                sku: 'R-SHIRT',
                orderId: '900',
                orderNumber: 'NX-1',
                customerName: 'Nadia Rahman',
                value: '1000.00',
                currency: 'BDT',
              },
            ],
            { range, summary: { units: 1, returned: 1, reported: 0, stock: 0 } },
          );
        },
        'POST /businesses/101/exports/sales': ({ body }) => {
          bodies.push(body);
          return [200, {}];
        },
      },
    });
    const user = userEvent.setup();
    renderRoute('/app/101/products?view=sold&range=custom&from=2026-11-01&to=2026-11-30');
    expect(await screen.findByText(/4 units sold for ৳4,000/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Download every sale' }));
    await waitFor(() => expect(bodies).toEqual([range]));
    await waitFor(() =>
      expect(saved).toEqual(['dhaka-threads-sales-2026-11-01-to-2026-11-30.xlsx']),
    );

    await user.click(screen.getByRole('tab', { name: 'Defective' }));
    const row = (await screen.findByText('Torn sleeve')).closest('tr');
    expect(within(row).getByText('Came back')).toBeInTheDocument();
    expect(seen).toEqual([
      ['sold', range.from, range.to],
      ['defects', range.from, range.to],
    ]);
  });
});
