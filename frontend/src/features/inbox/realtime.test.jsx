import { act, screen, waitFor } from '@testing-library/react';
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
});
