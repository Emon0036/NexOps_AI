import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockApi } from '../../test/mockApi.js';
import { renderRoute } from '../../test/renderRoute.jsx';
import { addToCart, getCart } from './cart.js';
import { saveOrder, savedOrders } from './savedOrders.js';

const TOKEN = 'a'.repeat(43);

const store = {
  slug: 'elora',
  name: 'Elora Atelier',
  tagline: null,
  heroTitle: null,
  heroBody: null,
  accentColor: '#7a2e3a',
  look: 'modern',
  accentText: '#ffffff',
  logo: null,
  hero: null,
  contact: { email: null, phone: null, address: null },
  policies: { shipping: null, returns: 'Within 7 days.', privacy: null },
  delivery: {
    options: [{ id: '5', label: 'Inside Dhaka', fee: '80.00', eta: '1-2 days' }],
    freeDeliveryMin: null,
  },
  currency: 'BDT',
  aiChatEnabled: false,
  categories: [],
};

function quote(total = '2580.00', unitPrice = '1250.00') {
  return {
    lines: [
      {
        slug: 'cotton-kurti',
        name: 'Cotton Kurti',
        quantity: 2,
        unitPrice,
        image: null,
        status: 'ok',
        lineTotal: (Number(unitPrice) * 2).toFixed(2),
      },
    ],
    subtotal: (Number(total) - 80).toFixed(2),
    deliveryOptionId: '5',
    deliveryFee: '80.00',
    freeDelivery: false,
    total,
    currency: 'BDT',
    ready: true,
    deliveryOptions: store.delivery.options,
  };
}

const placed = {
  orderNumber: 'NX-0123456789ABCDEF',
  status: 'pending',
  paymentMethod: 'COD',
  placedAt: '2026-12-17T10:00:00.000Z',
  items: [{ name: 'Cotton Kurti', quantity: 2, unitPrice: '1250.00', lineTotal: '2500.00' }],
  subtotal: '2500.00',
  discount: '0.00',
  deliveryFee: '80.00',
  total: '2580.00',
  currency: 'BDT',
  deliveryLabel: 'Inside Dhaka',
  shipTo: { name: 'Nusrat Jahan', city: 'Dhaka', area: null, phone: '••••••••111' },
};

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

const button = (name) => screen.getByRole('button', { name });

/** Shipping → Delivery → Payment → Review, filling the form when it is empty. */
async function toReview(user, { fill = true } = {}) {
  if (fill) {
    await user.type(await screen.findByLabelText('Full name'), 'Nusrat Jahan');
    await user.type(screen.getByLabelText('Phone'), '01711000111');
    await user.type(screen.getByLabelText('Address'), 'House 12, Road 5');
    await user.type(screen.getByLabelText('City'), 'Dhaka');
  }
  await user.click(button('Continue to delivery'));
  await user.click(await screen.findByRole('button', { name: 'Continue to payment' }));
  await user.click(await screen.findByRole('button', { name: 'Review order' }));
  await screen.findByRole('heading', { name: 'Review your order' });
}

const tracking = { token: TOKEN, expiresAt: '2027-02-15T10:00:00.000Z' };

describe('guest checkout', () => {
  it('places a COD order at the quoted total, clears the cart and opens tracking', async () => {
    addToCart('elora', 'cotton-kurti', 2);
    const bodies = [];
    mockApi({
      user: null,
      routes: {
        'GET /storefronts/elora': () => [200, { store }],
        'POST /storefronts/elora/checkout/quote': () => [200, { quote: quote() }],
        'POST /storefronts/elora/orders': ({ body }) => {
          bodies.push(body);
          return [
            201,
            { order: placed, tracking: { token: TOKEN, expiresAt: '2027-02-15T10:00:00.000Z' } },
          ];
        },
        'POST /storefronts/elora/orders/track': ({ body }) =>
          body.token === TOKEN ? [200, { order: placed }] : [404, 'TRACKING_NOT_FOUND'],
      },
    });
    const user = userEvent.setup();
    const { router } = renderRoute('/store/elora/checkout');

    expect(await screen.findByTestId('checkout-total')).toHaveTextContent('৳2,580');
    // An empty form stays on the first step and says what is missing.
    await user.click(button('Continue to delivery'));
    expect(screen.getByLabelText('Phone')).toBeInvalid();
    expect(screen.getByText('Enter your address.')).toBeInTheDocument();
    await toReview(user);
    expect(screen.getAllByText('Cash on delivery').length).toBeGreaterThan(0);
    await user.click(button('Edit delivery method'));
    expect(await screen.findByRole('radio', { name: /Inside Dhaka/ })).toBeChecked();
    await user.click(button('Continue to payment'));
    await user.click(await screen.findByRole('button', { name: 'Review order' }));
    await user.click(await screen.findByRole('button', { name: 'Place order · ৳2,580' }));

    expect(
      await screen.findByRole('heading', { name: 'Thank you, Nusrat Jahan' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Pay ৳2,580 in cash/)).toBeInTheDocument();
    expect(router.state.location.hash).toBe(`#${TOKEN}`);
    expect(bodies[0]).toMatchObject({
      items: [{ slug: 'cotton-kurti', quantity: 2 }],
      deliveryOptionId: '5',
      contact: { name: 'Nusrat Jahan', phone: '01711000111', email: null },
      address: { line: 'House 12, Road 5', city: 'Dhaka', area: null },
      expectedTotal: '2580.00',
    });
    expect(bodies[0].requestKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(getCart('elora')).toEqual([]);
    expect(savedOrders('elora')).toMatchObject([{ orderNumber: placed.orderNumber, token: TOKEN }]);
    // Nothing personal is kept on the device.
    expect(window.localStorage.getItem('nexops:orders:v1:elora')).not.toMatch(/Nusrat|0171|House/);
  });

  it('shows the new total when prices changed and uses a new key for the new submission', async () => {
    addToCart('elora', 'cotton-kurti', 2);
    const keys = [];
    mockApi({
      user: null,
      routes: {
        'GET /storefronts/elora': () => [200, { store }],
        'POST /storefronts/elora/checkout/quote': () => [200, { quote: quote() }],
        'POST /storefronts/elora/orders': ({ body }) => {
          keys.push([body.requestKey, body.expectedTotal]);
          if (keys.length === 1)
            return [
              409,
              {
                error: {
                  code: 'QUOTE_CHANGED',
                  message:
                    'Prices or delivery changed. Check the new total and place the order again.',
                  requestId: 'r',
                  details: { quote: quote('2780.00', '1350.00') },
                },
              },
            ];
          return [
            201,
            { order: placed, tracking: { token: TOKEN, expiresAt: '2027-02-15T10:00:00.000Z' } },
          ];
        },
        'POST /storefronts/elora/orders/track': () => [200, { order: placed }],
      },
    });
    const user = userEvent.setup();
    renderRoute('/store/elora/checkout');
    await screen.findByTestId('checkout-total');
    await toReview(user);
    await user.click(button('Place order · ৳2,580'));

    expect(await screen.findByRole('alert')).toHaveTextContent('Prices or delivery changed');
    expect(screen.getByTestId('checkout-total')).toHaveTextContent('৳2,780');
    await user.click(button('Place order · ৳2,780'));
    await screen.findByRole('heading', { name: 'Thank you, Nusrat Jahan' });
    expect(keys[1][1]).toBe('2780.00');
    expect(keys[1][0]).not.toBe(keys[0][0]);
  });

  it('keeps the request key when the answer to an order was lost', async () => {
    addToCart('elora', 'cotton-kurti', 2);
    const keys = [];
    mockApi({
      user: null,
      routes: {
        'GET /storefronts/elora': () => [200, { store }],
        'POST /storefronts/elora/checkout/quote': () => [200, { quote: quote() }],
        'POST /storefronts/elora/orders': ({ body }) => {
          keys.push(body.requestKey);
          if (keys.length === 1) throw new TypeError('Failed to fetch');
          return [200, { order: placed, tracking }];
        },
        'POST /storefronts/elora/orders/track': () => [200, { order: placed }],
      },
    });
    const user = userEvent.setup();
    renderRoute('/store/elora/checkout');
    await toReview(user);
    await user.click(button('Place order · ৳2,580'));
    expect(await screen.findByRole('alert')).toHaveTextContent('it will not be placed twice');
    await user.click(button('Place order · ৳2,580'));
    await screen.findByRole('heading', { name: 'Thank you, Nusrat Jahan' });
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });

  it('cannot skip ahead with a typed step, and buys one product without touching the cart', async () => {
    addToCart('elora', 'silk-saree', 3);
    const bodies = [];
    mockApi({
      user: null,
      routes: {
        'GET /storefronts/elora': () => [
          200,
          { store: { ...store, pages: [{ ref: 'elora-page', name: 'Elora', collection: null }] } },
        ],
        'POST /storefronts/elora/checkout/quote': ({ body }) => {
          expect(body.items).toEqual([{ slug: 'cotton-kurti', quantity: 2 }]);
          return [200, { quote: quote() }];
        },
        'POST /storefronts/elora/orders': ({ body }) => {
          bodies.push(body);
          return [201, { order: placed, tracking }];
        },
        'POST /storefronts/elora/orders/track': () => [200, { order: placed }],
      },
    });
    const user = userEvent.setup();
    renderRoute('/store/elora/checkout?buy=cotton-kurti&qty=2&step=4&ref=elora-page');
    expect(
      await screen.findByRole('heading', { name: 'Shipping information' }),
    ).toBeInTheDocument();
    await toReview(user);
    await user.click(button('Place order · ৳2,580'));
    await screen.findByRole('heading', { name: 'Thank you, Nusrat Jahan' });
    expect(getCart('elora')).toEqual([{ slug: 'silk-saree', qty: 3 }]);
    expect(bodies[0]).toMatchObject({
      items: [{ slug: 'cotton-kurti', quantity: 2 }],
      ref: 'elora-page',
    });
  });

  it('explains a refused code and sends only a code the server accepted', async () => {
    addToCart('elora', 'cotton-kurti', 2);
    const bodies = [];
    mockApi({
      user: null,
      routes: {
        'GET /storefronts/elora': () => [200, { store }],
        'POST /storefronts/elora/checkout/quote': ({ body }) => {
          if (!body.code) return [200, { quote: quote() }];
          return body.code === 'EID'
            ? [
                200,
                {
                  quote: {
                    ...quote('2330.00'),
                    subtotal: '2500.00',
                    discount: '250.00',
                    offers: [{ name: 'Eid offer', code: 'EID', amount: '250.00' }],
                    coupon: { code: 'EID', applied: true, reason: null },
                  },
                },
              ]
            : [
                200,
                {
                  quote: { ...quote(), coupon: { code: 'VIP', applied: false, reason: 'sign_in' } },
                },
              ];
        },
        'POST /storefronts/elora/orders': ({ body }) => {
          bodies.push(body);
          return [201, { order: placed, tracking }];
        },
        'POST /storefronts/elora/orders/track': () => [200, { order: placed }],
      },
    });
    const user = userEvent.setup();
    renderRoute('/store/elora/checkout');
    await user.type(await screen.findByLabelText('Discount code'), 'VIP');
    await user.click(button('Apply code'));
    expect(await screen.findByText('Sign in to use this code.')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Discount code'));
    await user.type(screen.getByLabelText('Discount code'), 'EID');
    await user.click(button('Apply code'));
    expect(await screen.findByText('Code EID applied')).toBeInTheDocument();
    expect(screen.getByText('Eid offer (EID)')).toBeInTheDocument();
    expect(screen.getByTestId('checkout-total')).toHaveTextContent('৳2,330');
    await toReview(user);
    await user.click(button('Place order · ৳2,330'));
    await screen.findByRole('heading', { name: 'Thank you, Nusrat Jahan' });
    expect(bodies[0]).toMatchObject({ code: 'EID', expectedTotal: '2330.00' });
  });

  it('lists orders saved on this device and explains an unknown link', async () => {
    saveOrder('elora', {
      orderNumber: placed.orderNumber,
      token: TOKEN,
      expiresAt: '2099-01-01T00:00:00.000Z',
      placedAt: placed.placedAt,
      total: '2580.00',
      currency: 'BDT',
    });
    mockApi({
      user: null,
      routes: {
        'GET /storefronts/elora': () => [200, { store }],
        'POST /storefronts/elora/orders/track': ({ body }) =>
          body.token === TOKEN
            ? [200, { order: { ...placed, status: 'shipped' } }]
            : [404, 'TRACKING_NOT_FOUND'],
      },
    });
    const user = userEvent.setup();
    renderRoute(`/store/elora/orders/track#${'b'.repeat(43)}`);
    expect(await screen.findByRole('alert')).toHaveTextContent("couldn't find an order");

    await user.click(screen.getByRole('link', { name: /NX-0123456789ABCDEF/ }));
    expect(await screen.findByRole('heading', { name: 'Your order' })).toBeInTheDocument();
    const progress = screen.getByRole('list', { name: 'Order progress' });
    expect(within(progress).getByText('On the way').closest('li')).toHaveAttribute(
      'aria-current',
      'step',
    );
  });
});

describe('E07 payment settings and tracking', () => {
  it('shows the store COD note, and blocks ordering when the store turned COD off', async () => {
    addToCart('elora', 'cotton-kurti', 2);
    const withNote = {
      ...store,
      payment: {
        cod: { enabled: true, note: 'Keep the exact amount ready.' },
        online: { enabled: false },
      },
    };
    mockApi({
      user: null,
      routes: {
        'GET /storefronts/elora': () => [200, { store: withNote }],
        'POST /storefronts/elora/checkout/quote': () => [200, { quote: quote() }],
      },
    });
    const user = userEvent.setup();
    const first = renderRoute('/store/elora/checkout');
    await screen.findByTestId('checkout-total');
    await toReview(user);
    await user.click(button('Back'));
    expect(await screen.findByText('Keep the exact amount ready.')).toBeInTheDocument();
    first.unmount();

    mockApi({
      user: null,
      routes: {
        'GET /storefronts/elora': () => [
          200,
          {
            store: {
              ...withNote,
              payment: { cod: { enabled: false, note: null }, online: { enabled: false } },
            },
          },
        ],
        'POST /storefronts/elora/checkout/quote': () => [200, { quote: quote() }],
      },
    });
    renderRoute('/store/elora/checkout');
    expect(await screen.findByText(/not taking orders right now/)).toBeInTheDocument();
    await screen.findByTestId('checkout-total');
    await user.type(screen.getByLabelText('Full name'), 'Nusrat Jahan');
    await user.type(screen.getByLabelText('Phone'), '01711000111');
    await user.type(screen.getByLabelText('Address'), 'House 12, Road 5');
    await user.type(screen.getByLabelText('City'), 'Dhaka');
    await user.click(button('Continue to delivery'));
    await user.click(await screen.findByRole('button', { name: 'Continue to payment' }));
    expect(await screen.findByRole('button', { name: 'Review order' })).toBeDisabled();
  });

  it('shows manual delivery details and step dates on the tracking page', async () => {
    mockApi({
      user: null,
      routes: {
        'GET /storefronts/elora': () => [200, { store }],
        'POST /storefronts/elora/orders/track': () => [
          200,
          {
            order: {
              ...placed,
              status: 'shipped',
              paymentStatus: 'pending',
              delivery: { courier: 'Own rider', trackingCode: 'ELR-1001' },
              timeline: [
                { status: 'confirmed', at: '2026-12-18T04:00:00.000Z' },
                { status: 'shipped', at: '2026-12-19T04:00:00.000Z' },
              ],
            },
          },
        ],
      },
    });
    renderRoute(`/store/elora/orders/track#${TOKEN}`);
    expect(await screen.findByText('Own rider')).toBeInTheDocument();
    expect(screen.getByText('ELR-1001')).toBeInTheDocument();
    const progress = screen.getByRole('list', { name: 'Order progress' });
    expect(within(progress).getByText('19 Dec')).toBeInTheDocument();
    expect(screen.getByText('Total, cash on delivery')).toBeInTheDocument();
  });
});

describe('signed-in checkout', () => {
  const account = {
    id: '7',
    name: 'Nusrat Jahan',
    email: 'nusrat@example.test',
    phone: '01711000111',
    emailVerified: true,
    createdAt: '2026-12-01T10:00:00.000Z',
  };
  const home = {
    id: '3',
    label: 'Home',
    recipientName: 'Nusrat Jahan',
    phone: '01711000111',
    line: 'House 12, Road 5',
    area: 'Dhanmondi',
    city: 'Dhaka',
    isDefault: true,
  };
  const signedIn = (more = {}) => ({
    'GET /storefronts/elora': () => [200, { store }],
    'GET /storefronts/elora/account/session': () => [200, { account }],
    'GET /storefronts/elora/account/shopping': () => [200, { cart: [], wishlist: [] }],
    'PUT /storefronts/elora/account/shopping': () => [200, { cart: [], wishlist: [] }],
    'GET /storefronts/elora/account/addresses': () => [200, { addresses: [home] }],
    'POST /storefronts/elora/checkout/quote': () => [200, { quote: quote() }],
    ...more,
  });

  it('copies a saved address into the order and saves a new one only when asked', async () => {
    addToCart('elora', 'cotton-kurti', 2);
    const orders = [];
    const { calls } = mockApi({
      user: null,
      routes: signedIn({
        'POST /storefronts/elora/orders': ({ body }) => {
          orders.push(body);
          return [201, { order: placed, tracking }];
        },
        'POST /storefronts/elora/orders/track': () => [200, { order: placed }],
        'POST /storefronts/elora/account/addresses': ({ body }) => [
          201,
          { address: { ...body, id: '4', label: null, isDefault: false } },
        ],
      }),
    });
    const user = userEvent.setup();
    renderRoute('/store/elora/checkout');
    // Nothing is taken from the address book until the shopper picks an address.
    const choice = await screen.findByRole('radio', { name: /Home/ });
    expect(choice).not.toBeChecked();
    expect(screen.getByLabelText('Address')).toHaveValue('');
    expect(screen.getByLabelText('Full name')).toHaveValue('Nusrat Jahan');
    await user.click(choice);
    expect(screen.getByLabelText('City')).toHaveValue('Dhaka');
    expect(screen.queryByLabelText('Save this address to my account')).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText('Address'));
    await user.type(screen.getByLabelText('Address'), 'Flat 4, Road 9');
    await user.click(screen.getByLabelText('Save this address to my account'));
    await toReview(user, { fill: false });
    await user.click(button('Place order · ৳2,580'));
    expect(await screen.findByRole('link', { name: 'View my orders' })).toHaveAttribute(
      'href',
      '/store/elora/account/orders',
    );
    expect(orders[0].address).toEqual({
      line: 'Flat 4, Road 9',
      city: 'Dhaka',
      area: 'Dhanmondi',
    });
    const writes = calls.filter((c) => c.path.includes('/addresses') && c.method !== 'GET');
    expect(writes.map((c) => [c.method, c.body.line])).toEqual([['POST', 'Flat 4, Road 9']]);
  });

  it('does not fall back to a guest order when the session ended', async () => {
    addToCart('elora', 'cotton-kurti', 2);
    let attempts = 0;
    mockApi({
      user: null,
      routes: signedIn({
        'POST /storefronts/elora/orders': () => {
          attempts += 1;
          return [401, 'CUSTOMER_UNAUTHENTICATED'];
        },
      }),
    });
    const user = userEvent.setup();
    renderRoute('/store/elora/checkout');
    await user.click(await screen.findByRole('radio', { name: /Home/ }));
    await toReview(user, { fill: false });
    await user.click(button('Place order · ৳2,580'));
    expect(
      await screen.findByText(/You were signed out, so the order was not placed/),
    ).toBeVisible();
    expect(attempts).toBe(1);
    expect(getCart('elora')).toHaveLength(1);
  });

  it('asks a guest to sign in when the store requires an account, keeping the way back', async () => {
    addToCart('elora', 'cotton-kurti', 2);
    mockApi({
      user: null,
      routes: {
        'GET /storefronts/elora': () => [200, { store: { ...store, checkout: { guest: false } } }],
        'GET /storefronts/elora/account/session': () => [200, { account: null }],
        'POST /storefronts/elora/checkout/quote': () => [
          200,
          { quote: { ...quote(), signInRequired: true } },
        ],
      },
    });
    renderRoute('/store/elora/checkout?buy=cotton-kurti&qty=2');
    expect(
      await screen.findByRole('heading', { name: 'Sign in to check out' }),
    ).toBeInTheDocument();
    const main = screen.getByRole('main');
    expect(within(main).getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      `/store/elora/account/sign-in?next=${encodeURIComponent('/store/elora/checkout?buy=cotton-kurti&qty=2')}`,
    );
    expect(screen.queryByLabelText('Full name')).not.toBeInTheDocument();
  });

  it('lists and opens the orders of the account', async () => {
    mockApi({
      user: null,
      routes: signedIn({
        'GET /storefronts/elora/account/orders': () => [
          200,
          {
            store: { name: 'Elora Atelier', open: true },
            items: [
              {
                orderNumber: placed.orderNumber,
                status: 'delivered',
                paymentStatus: 'paid',
                total: '2580.00',
                currency: 'BDT',
                units: 2,
                placedAt: placed.placedAt,
              },
            ],
            total: 1,
            page: 1,
            pageSize: 10,
          },
        ],
        [`GET /storefronts/elora/account/orders/${placed.orderNumber}`]: () => [
          200,
          {
            store: { name: 'Elora Atelier', open: true },
            order: {
              ...placed,
              paymentStatus: 'paid',
              items: [{ ...placed.items[0], options: { Size: 'M' }, returnedQuantity: 1 }],
              shipTo: { ...placed.shipTo, phone: '01711000111', address: 'House 12, Road 5' },
              requests: [],
              canCancel: false,
              canReturn: false,
              returnUntil: null,
            },
          },
        ],
      }),
    });
    const user = userEvent.setup();
    renderRoute('/store/elora/account/orders');
    await user.click(await screen.findByRole('link', { name: /NX-0123456789ABCDEF/ }));
    expect(
      await screen.findByRole('heading', { name: 'Order NX-0123456789ABCDEF' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Size: M')).toBeInTheDocument();
    expect(screen.getByText('1 returned')).toBeInTheDocument();
    expect(screen.getByText(/House 12, Road 5/)).toBeInTheDocument();
  });

  it('keeps the order history reachable after the store closes, and nothing else', async () => {
    const closed = {
      'GET /storefronts/elora': () => [404, 'STORE_NOT_FOUND'],
      'GET /storefronts/elora/account/orders': () => [
        200,
        {
          store: { name: 'Elora Atelier', open: false },
          items: [],
          total: 0,
          page: 1,
          pageSize: 10,
        },
      ],
    };
    mockApi({ user: null, routes: signedIn(closed) });
    const first = renderRoute('/store/elora/account/orders');
    expect(await screen.findByText(/This store is closed at the moment/)).toBeInTheDocument();
    expect(await screen.findByText(/No orders yet/)).toBeInTheDocument();
    first.unmount();
    const second = renderRoute('/store/elora/products');
    expect(await screen.findByText("This store isn't available")).toBeInTheDocument();
    second.unmount();

    // A store that never opened has no session route either, so it looks unknown.
    mockApi({
      user: null,
      routes: { ...closed, 'GET /storefronts/elora/account/session': () => [404, 'NOT_FOUND'] },
    });
    renderRoute('/store/elora/account/orders');
    expect(await screen.findByText("This store isn't available")).toBeInTheDocument();
  });
});

describe('admin orders', () => {
  it('shows where an order came from, records a partial return and packs supplied lines', async () => {
    const order = {
      id: '900',
      orderNumber: 'NX-0123456789ABCDEF',
      customerId: '44',
      customerName: 'Nusrat Jahan',
      status: 'delivered',
      paymentStatus: 'paid',
      paymentMethod: 'COD',
      source: 'storefront',
      subtotal: '2500.00',
      discount: '250.00',
      deliveryFee: '80.00',
      total: '2330.00',
      currency: 'BDT',
      shipping: null,
      deliveryLabel: 'Inside Dhaka',
      deliveryKind: 'standard',
      referral: 'Elora Page',
      signedIn: true,
      promotions: [{ name: 'Eid offer', code: 'EID', amount: '250.00' }],
      createdAt: '2026-12-17T10:00:00.000Z',
      updatedAt: '2026-12-17T10:00:00.000Z',
      items: [
        {
          id: '1',
          productId: '7',
          productName: 'Cotton Kurti',
          productSku: 'ELA-KURTI',
          quantity: 2,
          unitPrice: '1250.00',
          lineTotal: '2500.00',
          options: { Size: 'M' },
          returnedQuantity: 0,
          packedAt: null,
          stockOwner: 'Warehouse Co',
        },
      ],
      timeline: [],
    };
    const line = {
      id: '55',
      orderNumber: 'NX-AAAA',
      store: 'Noksha',
      orderStatus: 'confirmed',
      placedAt: '2026-12-17T10:00:00.000Z',
      delivery: 'standard',
      sku: 'EL-1',
      name: 'Linen Shirt',
      options: null,
      quantity: 1,
      returnedQuantity: 0,
      packedAt: null,
    };
    const sent = [];
    mockApi({
      routes: {
        'GET /businesses/101/orders': () => [
          200,
          { items: [order], total: 1, page: 1, pageSize: 20 },
        ],
        'GET /businesses/101/orders/900': () => [200, { order }],
        'POST /businesses/101/orders/900/returns': ({ body }) => {
          sent.push(body);
          return [
            200,
            { order: { ...order, items: [{ ...order.items[0], returnedQuantity: 1 }] } },
          ];
        },
        'GET /businesses/101/fulfillment': () => [
          200,
          { items: [line], total: 1, page: 1, pageSize: 20 },
        ],
        'PATCH /businesses/101/fulfillment/55': ({ body }) => {
          sent.push(body);
          return [200, { item: { ...line, packedAt: '2026-12-18T10:00:00.000Z' } }];
        },
      },
    });
    const user = userEvent.setup();
    renderRoute('/app/101/orders');
    await user.click(
      await screen.findByRole('button', { name: `View order ${order.orderNumber}` }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Came from the Page Elora Page')).toBeInTheDocument();
    expect(within(dialog).getByText('Stock from Warehouse Co, not packed yet')).toBeInTheDocument();
    expect(within(dialog).getByText('Eid offer (EID)')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Record returned items' }));
    await user.type(within(dialog).getByLabelText('Returned units of Cotton Kurti'), '1');
    await user.click(within(dialog).getByRole('button', { name: 'Save return' }));
    expect(await within(dialog).findByText('1 returned')).toBeInTheDocument();
    expect(sent).toEqual([{ items: [{ itemId: '1', returnedQuantity: 1 }], restock: true }]);
    await user.click(within(dialog).getByRole('button', { name: 'Close dialog' }));

    await user.click(await screen.findByRole('tab', { name: 'For other stores' }));
    await user.click(await screen.findByRole('button', { name: /Mark packed: Linen Shirt/ }));
    await waitFor(() => expect(sent[1]).toEqual({ packed: true }));
  });

  it('labels storefront orders and shows the checkout details', async () => {
    const order = {
      id: '900',
      orderNumber: 'NX-0123456789ABCDEF',
      customerId: '44',
      customerName: 'Nusrat Jahan',
      status: 'pending',
      paymentStatus: 'pending',
      paymentMethod: 'COD',
      source: 'storefront',
      subtotal: '2500.00',
      discount: '0.00',
      deliveryFee: '80.00',
      total: '2580.00',
      currency: 'BDT',
      shipping: {
        name: 'Nusrat Jahan',
        phone: '01711000111',
        email: null,
        address: 'House 12, Road 5',
        city: 'Dhaka',
        area: 'Dhanmondi',
      },
      deliveryLabel: 'Inside Dhaka',
      customerNote: 'Call before delivery',
      createdAt: '2026-12-17T10:00:00.000Z',
      updatedAt: '2026-12-17T10:00:00.000Z',
      items: [
        {
          id: '1',
          productId: '7',
          productName: 'Cotton Kurti',
          productSku: 'ELA-KURTI',
          quantity: 2,
          unitPrice: '1250.00',
          lineTotal: '2500.00',
        },
      ],
    };
    const statuses = [];
    mockApi({
      routes: {
        'GET /businesses/101/orders': () => [
          200,
          { items: [order], total: 1, page: 1, pageSize: 20 },
        ],
        'GET /businesses/101/orders/900': () => [200, { order }],
        'PATCH /businesses/101/orders/900/status': ({ body }) => {
          statuses.push(body.status);
          return [200, { order: { ...order, status: body.status } }];
        },
      },
    });
    const user = userEvent.setup();
    renderRoute('/app/101/orders');

    const row = (await screen.findByText('NX-0123456789ABCDEF')).closest('tr');
    expect(within(row).getByText('Storefront')).toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: 'View order NX-0123456789ABCDEF' }));
    const dialog = await screen.findByRole('dialog', { name: 'Order NX-0123456789ABCDEF' });
    expect(within(dialog).getByText('House 12, Road 5')).toBeInTheDocument();
    expect(within(dialog).getByText('Call before delivery')).toBeInTheDocument();
    expect(within(dialog).getByText('ELA-KURTI')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Cancel order' }));
    expect(within(dialog).getByText(/Its items go back into stock/)).toBeInTheDocument();
    expect(statuses).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Keep order' }));
    await user.click(within(dialog).getByRole('button', { name: 'Confirm order' }));
    await waitFor(() => expect(statuses).toEqual(['confirmed']));
  });
});
