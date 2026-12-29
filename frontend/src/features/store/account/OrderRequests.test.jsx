import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockApi } from '../../../test/mockApi.js';
import { renderRoute } from '../../../test/renderRoute.jsx';
import { getCart } from '../cart.js';

// Commerce 2.2 E07: cancellation and return requests, reorder and the receipt. Synthetic data.

const NUMBER = 'NX-0123456789ABCDEF';
const base = `/storefronts/elora/account/orders/${NUMBER}`;
const store = {
  slug: 'elora',
  name: 'Elora Atelier',
  heroTitle: 'Elora',
  accentColor: '#7a2e3a',
  accentText: '#ffffff',
  look: 'editorial',
  contact: { email: null, phone: null, address: null },
  policies: { shipping: null, returns: null, privacy: null },
  delivery: { options: [], freeDeliveryMin: null },
  currency: 'BDT',
  aiChatEnabled: false,
  categories: [],
};
const line = (id, name, quantity, returnedQuantity = 0) => ({
  id,
  name,
  quantity,
  returnedQuantity,
  options: null,
  unitPrice: '1000.00',
  lineTotal: '1000.00',
});
const baseOrder = {
  orderNumber: NUMBER,
  status: 'delivered',
  paymentMethod: 'COD',
  paymentStatus: 'paid',
  delivery: { kind: 'standard', courier: null, trackingCode: null },
  timeline: [],
  placedAt: '2026-12-20T10:00:00.000Z',
  paidAt: '2026-12-21T10:00:00.000Z',
  items: [line('11', 'Black Shirt', 2), line('12', 'Rose Attar', 1, 1)],
  subtotal: '2500.00',
  discount: '0.00',
  offers: [],
  deliveryFee: '80.00',
  total: '2580.00',
  refunded: '1000.00',
  currency: 'BDT',
  deliveryLabel: 'Inside Dhaka',
  shipTo: { name: 'Nusrat', phone: '01711000111', address: 'House 12', city: 'Dhaka', area: null },
  note: null,
  requests: [],
  canCancel: false,
  canReturn: true,
  returnUntil: '2099-01-01T00:00:00.000Z',
};

function setup(order, routes = {}) {
  const sent = [];
  mockApi({
    user: null,
    routes: {
      'GET /storefronts/elora': () => [200, { store }],
      'GET /storefronts/elora/account/session': () => [
        200,
        { account: { id: '7', name: 'Nusrat', email: 'n@example.test', emailVerified: true } },
      ],
      'POST /storefronts/elora/account/shopping/merge': () => [200, { cart: [], wishlist: [] }],
      'GET /storefronts/elora/account/shopping': () => [200, { cart: [], wishlist: [] }],
      'PUT /storefronts/elora/account/shopping': () => [200, { cart: [], wishlist: [] }],
      [`GET ${base}`]: () => [200, { store: { name: store.name, open: true }, order }],
      [`POST ${base}/requests`]: ({ body }) => {
        sent.push(body);
        const request = {
          id: '5',
          kind: body.kind,
          status: 'open',
          reason: body.reason,
          note: body.note,
          decisionNote: null,
          createdAt: '2026-12-22T10:00:00.000Z',
          decidedAt: null,
          items: [],
        };
        return [
          201,
          { store, order: { ...order, requests: [request], canCancel: false, canReturn: false } },
        ];
      },
      ...routes,
    },
  });
  renderRoute(`/store/elora/account/orders/${NUMBER}`);
  return { sent, user: userEvent.setup() };
}

beforeEach(() => {
  window.localStorage.clear();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

describe('order requests', () => {
  it('sends only the units chosen and offers none that already came back', async () => {
    const { sent, user } = setup(baseOrder);
    await user.click(await screen.findByRole('button', { name: 'Return items' }));
    const form = screen.getByRole('form', { name: 'Return items' });
    expect(within(form).queryByLabelText('How many of Rose Attar')).not.toBeInTheDocument();
    await user.click(within(form).getByRole('button', { name: 'Send request' }));
    expect(within(form).getByRole('alert')).toHaveTextContent('Choose a reason.');
    expect(sent).toEqual([]);

    await user.selectOptions(within(form).getByLabelText('How many of Black Shirt'), '2');
    await user.selectOptions(within(form).getByLabelText('Reason'), 'damaged');
    await user.click(within(form).getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('Waiting for the store')).toBeInTheDocument();
    expect(sent).toEqual([
      {
        kind: 'return',
        reason: 'damaged',
        note: null,
        items: [{ itemId: '11', quantity: 2 }],
      },
    ]);
    expect(screen.queryByRole('button', { name: 'Return items' })).not.toBeInTheDocument();
  });

  it('shows the refusal of the store and lets the customer read why a request failed', async () => {
    const declined = {
      id: '4',
      kind: 'cancel',
      status: 'declined',
      reason: 'too_slow',
      note: null,
      decisionNote: 'It left this morning.',
      createdAt: '2026-12-22T10:00:00.000Z',
      decidedAt: '2026-12-22T11:00:00.000Z',
      items: [],
    };
    const { user } = setup(
      {
        ...baseOrder,
        status: 'pending',
        requests: [declined],
        canCancel: true,
        canReturn: false,
        returnUntil: null,
      },
      { [`POST ${base}/requests`]: () => [409, 'REQUEST_NOT_ALLOWED'] },
    );
    expect(
      await screen.findByText('Message from the store: It left this morning.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ask to cancel' }));
    await user.selectOptions(screen.getByLabelText('Reason'), 'other');
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('REQUEST_NOT_ALLOWED');
  });

  it('puts available items in the cart once, names the rest, and prints the receipt', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    const { user } = setup(baseOrder, {
      [`POST ${base}/reorder`]: () => [
        200,
        {
          items: [
            { name: 'Black Shirt', slug: 'black-shirt', quantity: 1, ordered: 2 },
            { name: 'Rose Attar', slug: null, quantity: 0, ordered: 1 },
          ],
        },
      ],
    });
    const again = await screen.findByRole('button', { name: 'Order again' });
    await user.click(again);
    expect(await screen.findByText('Black Shirt: only 1 of 2')).toBeInTheDocument();
    expect(screen.getByText('Rose Attar: not available')).toBeInTheDocument();
    await waitFor(() => expect(again).toBeEnabled());
    await user.click(again);
    await screen.findByText('Black Shirt: only 1 of 2');
    expect(getCart('elora')).toEqual([{ slug: 'black-shirt', qty: 1 }]);

    expect(screen.getByText('Given back, as recorded by the store')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Print receipt' }));
    expect(print).toHaveBeenCalledOnce();
  });
});
