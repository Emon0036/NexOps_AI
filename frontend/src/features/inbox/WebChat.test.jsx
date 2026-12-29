import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { mockApi } from '../../test/mockApi.js';
import { renderRoute } from '../../test/renderRoute.jsx';

const sockets = [];
vi.mock('socket.io-client', () => ({
  io: vi.fn(() => {
    const handlers = {};
    const socket = {
      on: (event, handler) => {
        handlers[event] = handler;
        return socket;
      },
      emit: vi.fn((event, payload, ack) => ack?.({ ok: true })),
      disconnect: vi.fn(),
      fire: (event, payload) => handlers[event]?.(payload),
    };
    sockets.push(socket);
    return socket;
  }),
}));

const at = '2026-12-17T10:00:00.000Z';
const chat = (status, extra = {}) => ({
  id: '7',
  status,
  preview: 'আমার অর্ডারে সমস্যা',
  unread: 2,
  customerMessages: 2,
  lastMessageAt: at,
  handoffAt: at,
  createdAt: at,
  ...extra,
});
const msg = (id, author, text, extra = {}) => ({
  id,
  author,
  text,
  createdAt: at,
  products: [],
  cartProposal: null,
  suggestHandoff: false,
  ...extra,
});

describe('website chat in the unified inbox', () => {
  it('lists waiting chats, shows the thread and replies without Messenger', async () => {
    let status = 'waiting';
    const replies = [];
    const thread = () => ({
      chat: chat(status, { unread: 0 }),
      messages: [
        msg('1', 'customer', 'আমার অর্ডারে সমস্যা হয়েছে'),
        msg('2', 'ai', 'দুঃখিত, আমি দেখছি।', {
          products: [
            {
              slug: 'soft-attar',
              name: 'Soft attar',
              price: '1850.00',
              currency: 'BDT',
              inStock: true,
            },
          ],
        }),
        msg('3', 'system', 'The assistant can’t answer right now.', { flag: 'timeout' }),
        ...replies.map((text, i) => msg(`r${i}`, 'staff', text, { staffName: 'Rafiq Islam' })),
      ],
    });
    mockApi({
      routes: {
        'GET /businesses/101/web-chats': ({ searchParams }) => [
          200,
          {
            chats: searchParams.get('filter') === 'open' ? [chat(status)] : [],
            counts: { waiting: 1, human: 0, ai: 0, closed: 0, unread: 2 },
            chatEnabled: true,
            storeSlug: 'dhaka-threads',
            retentionDays: 30,
            assistantAvailable: true,
          },
        ],
        'GET /businesses/101/web-chats/7': () => [200, thread()],
        'POST /businesses/101/web-chats/7/messages': ({ body }) => {
          replies.push(body.text);
          status = 'human';
          return [201, { message: msg('r', 'staff', body.text, { staffName: 'Rafiq Islam' }) }];
        },
      },
    });
    const user = userEvent.setup();
    renderRoute('/app/101/inbox?channel=website');

    expect(
      await screen.findByRole('link', { name: 'Website chat', current: 'page' }),
    ).toBeVisible();
    const list = await screen.findByRole('list', { name: 'Chats' });
    await user.click(within(list).getByRole('button', { name: /Shopper #7/ }));
    expect(await screen.findByText('দুঃখিত, আমি দেখছি।')).toBeInTheDocument();
    expect(screen.getByText(/Soft attar · ৳1,850/)).toBeInTheDocument();
    expect(screen.getByText('(AI timed out)')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Reply to shopper'), 'আমি দেখছি, একটু অপেক্ষা করুন।');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('আমি দেখছি, একটু অপেক্ষা করুন।')).toBeInTheDocument();
    expect(replies).toEqual(['আমি দেখছি, একটু অপেক্ষা করুন।']);
    expect(await screen.findByRole('button', { name: 'Hand back to AI' })).toBeInTheDocument();

    // A live event reloads the list.
    const socket = sockets.at(-1);
    await act(async () => socket.fire('webchat:updated', { businessId: '101', chatId: '7' }));
  });

  it('names a signed-in shopper and the orders the chat showed them', async () => {
    const named = chat('ai', { customerName: 'Asha Rahman' });
    mockApi({
      routes: {
        'GET /businesses/101/web-chats': () => [
          200,
          {
            chats: [named],
            counts: { waiting: 0, human: 0, ai: 1, closed: 0, unread: 0 },
            chatEnabled: true,
            storeSlug: 'dhaka-threads',
            retentionDays: 30,
            assistantAvailable: true,
          },
        ],
        'GET /businesses/101/web-chats/7': () => [
          200,
          {
            chat: named,
            messages: [msg('1', 'ai', 'Your order', { orderNumbers: ['NX-AB12CD34EF56AB78'] })],
          },
        ],
      },
    });
    renderRoute('/app/101/inbox?channel=website&chat=7');
    expect(await screen.findByRole('heading', { name: 'Asha Rahman' })).toBeInTheDocument();
    expect(screen.getByText(/Signed in to the store/)).toBeInTheDocument();
    expect(await screen.findByText(/their order NX-AB12CD34EF56AB78/)).toBeInTheDocument();
  });

  it('explains how to turn chat on when the store has it off', async () => {
    mockApi({
      routes: {
        'GET /businesses/101/web-chats': () => [
          200,
          {
            chats: [],
            counts: { waiting: 0, human: 0, ai: 0, closed: 0, unread: 0 },
            chatEnabled: false,
            storeSlug: null,
            retentionDays: 30,
            assistantAvailable: true,
          },
        ],
      },
    });
    renderRoute('/app/101/inbox?channel=website');
    expect(await screen.findByRole('heading', { name: 'Website chat is off' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Storefront settings' })).toHaveAttribute(
      'href',
      '/app/101/storefront',
    );
  });
});
