import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi } from '../../test/mockApi.js';
import { renderRoute } from '../../test/renderRoute.jsx';

const sockets = [];
vi.mock('socket.io-client', () => ({
  io: vi.fn(() => {
    const handlers = {};
    const socket = {
      active: false,
      connected: false,
      on: (event, handler) => {
        handlers[event] = handler;
        return socket;
      },
      emit: vi.fn(),
      connect: vi.fn(),
      disconnect: vi.fn(),
      fire: (event, payload) => handlers[event]?.(payload),
    };
    sockets.push(socket);
    return socket;
  }),
}));

const inbox = {
  channels: [{ id: 'channel-1', pageId: '12345', pageName: 'Test Page', status: 'connected' }],
  conversations: [
    {
      id: 'conversation-1',
      status: 'open',
      contactName: 'Test Customer',
      unreadCount: 0,
      lastMessageAt: '2026-12-01T10:00:00.000Z',
      latestText: 'Hi',
      latestDirection: 'inbound',
      pageName: 'Test Page',
    },
  ],
  messages: { 'conversation-1': [] },
};
const count = (api, method, path) =>
  api.calls.filter((call) => call.method === method && call.path === path).length;

afterEach(() => {
  vi.useRealTimers();
  sockets.length = 0;
});

describe('Inbox live updates', () => {
  it('renews the session and reconnects after a refused handshake, and polls while offline', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = mockApi({ messenger: inbox });
    renderRoute('/app/101/inbox?c=conversation-1');
    await screen.findByRole('heading', { level: 1, name: 'Unified Inbox' });
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];

    const meBefore = count(api, 'GET', '/auth/me');
    act(() => socket.fire('connect_error', new Error('unauthorized')));
    expect(await screen.findByText('Live updates reconnecting; checking every 20 s')).toBeVisible();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_100);
    });
    await waitFor(() => expect(socket.connect).toHaveBeenCalledTimes(1));
    expect(count(api, 'GET', '/auth/me')).toBe(meBefore + 1);

    const listsBefore = count(api, 'GET', '/businesses/101/conversations');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_100);
    });
    await waitFor(() =>
      expect(count(api, 'GET', '/businesses/101/conversations')).toBeGreaterThan(listsBefore),
    );

    socket.connected = true;
    act(() => socket.fire('connect'));
    expect(socket.emit).toHaveBeenCalledWith(
      'business:join',
      { businessId: '101' },
      expect.any(Function),
    );
    act(() => socket.emit.mock.calls[0][2]({ ok: true }));
    expect(await screen.findByText('Live updates on')).toBeVisible();
  });

  it('switches between auto scan and manual scan and saves the choice', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      messenger: {
        ...inbox,
        channels: [
          { ...inbox.channels[0], scanMode: 'auto', lastSyncedAt: '2026-12-01T10:00:00.000Z' },
        ],
      },
    });
    renderRoute('/app/101/inbox?c=conversation-1');
    const auto = await screen.findByRole('button', { name: 'Auto scan' });
    const manual = screen.getByRole('button', { name: 'Manual scan' });
    expect(auto).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/Auto scan on · checks Messenger every 10 seconds/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeEnabled();

    await user.click(manual);
    await waitFor(() =>
      expect(
        api.calls.filter(
          (call) =>
            call.method === 'PATCH' && call.path === '/businesses/101/channels/channel-1/scan-mode',
        ),
      ).toHaveLength(1),
    );
    expect(
      api.calls.find((call) => call.method === 'PATCH' && call.path.endsWith('/scan-mode')).body,
    ).toEqual({ scanMode: 'manual' });
    expect(await screen.findByText(/Manual sync/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Manual scan' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // Sync now stays available in manual mode.
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Auto scan' }));
    expect(await screen.findByText(/Auto scan on/)).toBeVisible();
  });

  it('shows newly synced messages in the open thread without a page reload', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      messenger: {
        ...inbox,
        channels: [{ ...inbox.channels[0], scanMode: 'manual' }],
        messages: {
          'conversation-1': [
            {
              id: 'message-1',
              direction: 'inbound',
              text: 'Old customer message',
              senderName: 'Test Customer',
              sentAt: '2026-12-01T10:00:00.000Z',
              deliveryStatus: 'received',
            },
          ],
        },
      },
    });
    renderRoute('/app/101/inbox?c=conversation-1');
    expect(await screen.findByText('Old customer message')).toBeVisible();
    expect(screen.queryByText('Can you see me?')).not.toBeInTheDocument();

    // The message reaches the server (webhooks are not delivering), then Sync now imports it.
    api.messenger.messages['conversation-1'].push({
      id: 'message-2',
      direction: 'inbound',
      text: 'Can you see me?',
      senderName: 'Test Customer',
      sentAt: '2026-12-01T10:02:00.000Z',
      deliveryStatus: 'received',
    });
    await user.click(screen.getByRole('button', { name: 'Sync now' }));
    expect(await screen.findByText('Can you see me?')).toBeVisible();
    expect(count(api, 'POST', '/businesses/101/channels/channel-1/sync')).toBe(1);
  });
});
