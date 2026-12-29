import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockApi } from '../../test/mockApi.js';
import { renderRoute } from '../../test/renderRoute.jsx';
import { getCart } from './cart.js';

const TOKEN = 'c'.repeat(43);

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
  policies: { shipping: null, returns: 'Within 7 days.', privacy: 'We keep little.' },
  delivery: { options: [], freeDeliveryMin: null },
  currency: 'BDT',
  aiChatEnabled: true,
  categories: [],
};

const attar = {
  slug: 'soft-attar',
  name: 'হালকা সুগন্ধি আতর',
  category: 'সুগন্ধি',
  price: '1850.00',
  currency: 'BDT',
  inStock: true,
  image: null,
};

let seq = 10;
const message = (author, text, extra = {}) => ({
  id: String((seq += 1)),
  author,
  text,
  createdAt: '2026-12-17T10:00:00.000Z',
  products: [],
  cartProposal: null,
  suggestHandoff: false,
  ...extra,
});

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  Element.prototype.scrollTo = () => {};
});

describe('store chat widget', () => {
  it('stays closed until asked, discloses the AI and changes the cart only on Add to cart', async () => {
    const sent = [];
    mockApi({
      user: null,
      routes: {
        'GET /storefronts/elora': () => [200, { store }],
        'POST /storefronts/elora/chat': () => [200, { chat: null, assistant: true, messages: [] }],
        'POST /storefronts/elora/chat/messages': ({ body }) => {
          sent.push(body);
          return [
            201,
            {
              token: TOKEN,
              chat: { status: 'ai', assistant: true, remaining: 39 },
              messages: [
                message('customer', body.text),
                message('ai', 'হালকা সুগন্ধি আতর আছে, ৳১,৮৫০।', {
                  products: [attar],
                  cartProposal: { slug: 'soft-attar', quantity: 2 },
                }),
              ],
            },
          ];
        },
      },
    });
    const user = userEvent.setup();
    renderRoute('/store/elora/pages/returns');

    const launcher = await screen.findByRole('button', { name: 'Open chat' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(launcher);
    const panel = await screen.findByRole('dialog', { name: 'Elora Atelier' });
    expect(within(panel).getByText(/AI shopping assistant/)).toBeInTheDocument();
    expect(within(panel).getByText(/Answers come from an AI assistant/)).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Privacy policy' })).toBeInTheDocument();

    await user.type(
      within(panel).getByLabelText('Your message'),
      '৳২,০০০ এর মধ্যে হালকা সুগন্ধির কী আছে?',
    );
    await user.keyboard('{Enter}');

    const card = await within(panel).findByRole('link', { name: /হালকা সুগন্ধি আতর/ });
    expect(card).toHaveAttribute('href', '/store/elora/products/soft-attar');
    expect(card).toHaveTextContent('৳1,850');
    expect(sent[0]).toMatchObject({
      text: '৳২,০০০ এর মধ্যে হালকা সুগন্ধির কী আছে?',
      page: { type: 'other' },
      cart: [],
    });
    expect(sent[0]).not.toHaveProperty('token');
    expect(window.localStorage.getItem('nexops:chat:v1:elora')).toBe(TOKEN);

    // The proposal alone changes nothing; the shopper's click does.
    expect(getCart('elora')).toEqual([]);
    await user.click(within(panel).getByRole('button', { name: 'Add to cart' }));
    expect(getCart('elora')).toEqual([{ slug: 'soft-attar', qty: 2 }]);
    expect(within(panel).getByText('Added')).toBeInTheDocument();
  });

  it('offers a person when the assistant cannot answer, and hands the chat over', async () => {
    window.localStorage.setItem('nexops:chat:v1:elora', TOKEN);
    const handoffs = [];
    mockApi({
      user: null,
      routes: {
        'GET /storefronts/elora': () => [200, { store }],
        'POST /storefronts/elora/chat': ({ body }) => [
          200,
          {
            chat: { status: 'ai', assistant: true, remaining: 38 },
            assistant: true,
            messages:
              body.token === TOKEN
                ? [
                    message('customer', 'Is it long lasting?'),
                    message('system', 'The assistant can’t answer right now.', {
                      suggestHandoff: true,
                    }),
                  ]
                : [],
          },
        ],
        'POST /storefronts/elora/chat/handoff': ({ body }) => {
          handoffs.push(body);
          return [
            200,
            {
              chat: { status: 'waiting', assistant: false, remaining: 38 },
              messages: [message('system', 'A member of the store team will reply here.')],
            },
          ];
        },
      },
    });
    const user = userEvent.setup();
    renderRoute('/store/elora/pages/returns');
    await user.click(await screen.findByRole('button', { name: 'Open chat' }));
    const panel = await screen.findByRole('dialog');
    expect(await within(panel).findByText('Is it long lasting?')).toBeInTheDocument();
    const offers = within(panel).getAllByRole('button', { name: 'Talk to a person' });
    await user.click(offers.at(-1));
    expect(await within(panel).findByText('Waiting for the store team')).toBeInTheDocument();
    expect(handoffs).toEqual([{ token: TOKEN }]);
    expect(
      within(panel).queryByRole('button', { name: 'Talk to a person' }),
    ).not.toBeInTheDocument();
  });

  it('is absent when the owner turns chat off', async () => {
    mockApi({
      user: null,
      routes: {
        'GET /storefronts/elora': () => [200, { store: { ...store, aiChatEnabled: false } }],
      },
    });
    renderRoute('/store/elora/pages/returns');
    expect(await screen.findByRole('heading', { name: 'Returns policy' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open chat' })).not.toBeInTheDocument();
  });

  it('keeps a failed message for a retry with the same message ID', async () => {
    const ids = [];
    let fail = true;
    mockApi({
      user: null,
      routes: {
        'GET /storefronts/elora': () => [200, { store }],
        'POST /storefronts/elora/chat': () => [200, { chat: null, assistant: true, messages: [] }],
        'POST /storefronts/elora/chat/messages': ({ body }) => {
          ids.push(body.clientMessageId);
          if (fail) {
            fail = false;
            return [503, 'UNAVAILABLE'];
          }
          return [
            201,
            {
              token: TOKEN,
              chat: { status: 'ai', assistant: true, remaining: 39 },
              messages: [message('customer', body.text), message('ai', 'Delivery takes 1-2 days.')],
            },
          ];
        },
      },
    });
    const user = userEvent.setup();
    renderRoute('/store/elora/pages/returns');
    await user.click(await screen.findByRole('button', { name: 'Open chat' }));
    const panel = await screen.findByRole('dialog');
    await user.click(within(panel).getByRole('button', { name: 'How much is delivery?' }));
    expect(await within(panel).findByText(/wasn’t sent/)).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Try again' }));
    expect(await within(panel).findByText('Delivery takes 1-2 days.')).toBeInTheDocument();
    await waitFor(() => expect(ids).toHaveLength(2));
    expect(ids[0]).toBe(ids[1]);
  });

  describe('with a store account', () => {
    const asha = { id: '5', name: 'Asha', email: 'asha@example.com', phone: null };
    const orderCard = {
      orderNumber: 'NX-AB12CD34EF56AB78',
      status: 'shipped',
      placedAt: '2026-12-20T10:00:00.000Z',
    };
    const ended = [401, 'CUSTOMER_UNAUTHENTICATED'];
    const routes = (extra) => ({
      'GET /storefronts/elora': () => [200, { store }],
      'GET /storefronts/elora/account/session': () => [200, { account: asha }],
      'GET /storefronts/elora/account/shopping': () => [200, { cart: [], wishlist: [] }],
      ...extra,
    });
    const openPanel = async (user) => {
      await user.click(await screen.findByRole('button', { name: 'Open chat' }));
      return screen.findByRole('dialog', { name: 'Elora Atelier' });
    };

    it('uses the account chat without keeping a token, and links orders and sources', async () => {
      const sent = [];
      mockApi({
        user: null,
        routes: routes({
          'POST /storefronts/elora/chat': ({ body }) => {
            sent.push(body);
            return [200, { chat: null, assistant: true, messages: [] }];
          },
          'POST /storefronts/elora/chat/messages': ({ body }) => {
            sent.push(body);
            return [
              201,
              {
                chat: { status: 'ai', assistant: true, remaining: 39, saved: true },
                messages: [
                  message('customer', body.text),
                  message('ai', 'Here is what your account shows.', {
                    orders: [orderCard],
                    sources: [{ label: 'Returns policy', page: 'pages/returns' }],
                  }),
                ],
              },
            ];
          },
        }),
      });
      const user = userEvent.setup();
      renderRoute('/store/elora/pages/returns');
      const panel = await openPanel(user);
      expect(await within(panel).findByText(/saved to your account/)).toBeInTheDocument();
      await user.type(within(panel).getByLabelText('Your message'), 'where is my order?{Enter}');
      const order = await within(panel).findByRole('link', { name: /NX-AB12CD34EF56AB78/ });
      expect(order).toHaveAttribute('href', '/store/elora/account/orders/NX-AB12CD34EF56AB78');
      expect(order).toHaveTextContent('On the way');
      expect(within(panel).getByRole('link', { name: 'Returns policy' })).toHaveAttribute(
        'href',
        '/store/elora/pages/returns',
      );
      expect(sent).toHaveLength(2);
      expect(sent.every((body) => body.account === true && !('token' in body))).toBe(true);
      expect(window.localStorage.getItem('nexops:chat:v1:elora')).toBeNull();
    });

    it('asks before saving a guest chat to the account', async () => {
      window.localStorage.setItem('nexops:chat:v1:elora', TOKEN);
      const attached = [];
      const messages = [message('customer', 'Is it long lasting?')];
      const chat = { status: 'ai', assistant: true, remaining: 38, saved: false };
      mockApi({
        user: null,
        routes: routes({
          'POST /storefronts/elora/chat': () => [200, { chat, assistant: true, messages }],
          'POST /storefronts/elora/chat/attach': ({ body }) => {
            attached.push(body);
            return [200, { chat: { ...chat, saved: true }, assistant: true, messages }];
          },
        }),
      });
      const user = userEvent.setup();
      renderRoute('/store/elora/pages/returns');
      const panel = await openPanel(user);
      const offer = await within(panel).findByRole('group', { name: 'Save this chat' });
      expect(attached).toEqual([]);
      await user.click(within(offer).getByRole('button', { name: 'Save to my account' }));
      await waitFor(() =>
        expect(within(panel).queryByRole('group', { name: 'Save this chat' })).toBeNull(),
      );
      expect(attached).toEqual([{ token: TOKEN }]);
      expect(window.localStorage.getItem('nexops:chat:v1:elora')).toBeNull();
      expect(within(panel).getByText('Is it long lasting?')).toBeInTheDocument();
    });

    it('clears the account’s messages when the session has ended, and keeps the typed text', async () => {
      mockApi({
        user: null,
        routes: routes({
          'POST /storefronts/elora/chat': ({ body }) => [
            200,
            body.account
              ? {
                  chat: { status: 'ai', assistant: true, remaining: 38, saved: true },
                  assistant: true,
                  messages: [message('ai', 'Your order', { orders: [orderCard] })],
                }
              : { chat: null, assistant: true, messages: [] },
          ],
          'POST /storefronts/elora/chat/messages': () => ended,
        }),
      });
      const user = userEvent.setup();
      renderRoute('/store/elora/pages/returns');
      const panel = await openPanel(user);
      expect(await within(panel).findByText('NX-AB12CD34EF56AB78')).toBeInTheDocument();
      await user.type(within(panel).getByLabelText('Your message'), 'and the parcel?{Enter}');
      expect(await screen.findByText(/You were signed out/)).toBeInTheDocument();
      expect(screen.queryByText('NX-AB12CD34EF56AB78')).not.toBeInTheDocument();
      expect(screen.getByLabelText('Your message')).toHaveValue('and the parcel?');
    });
  });
});
