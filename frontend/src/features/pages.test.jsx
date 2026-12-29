import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { mockApi } from '../test/mockApi.js';
import { renderRoute } from '../test/renderRoute.jsx';

// Signed in by default; the auth page tests live in features/auth/auth.test.jsx.
beforeEach(() => {
  mockApi();
});

describe('password reset', () => {
  it('is marked unavailable, without promising an email', async () => {
    mockApi({ user: null });
    renderRoute('/forgot-password');
    const button = await screen.findByRole('button', { name: /send reset link/i });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleName(/unavailable/i);
    expect(screen.queryByText(/we.ll email you/i)).not.toBeInTheDocument();
  });
});

describe('onboarding', () => {
  it('validates the profile, then creates the business and opens it', async () => {
    const user = userEvent.setup();
    const api = mockApi({ businesses: [] });
    const { router } = renderRoute('/onboarding');
    await user.click(await screen.findByRole('button', { name: /continue/i }));
    expect(screen.getByText('Enter the business name.')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Business name'), 'Test Shop');
    await user.type(screen.getByLabelText(/contact phone/i), 'call me');
    await user.click(screen.getByRole('button', { name: /continue/i }));
    expect(screen.getByText(/enter a valid phone number/i)).toBeInTheDocument();

    await user.clear(screen.getByLabelText(/contact phone/i));
    await user.click(screen.getByRole('button', { name: /continue/i }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Review your setup' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /create business/i }));

    await screen.findByRole('heading', { level: 1, name: /good (morning|afternoon|evening)/i });
    const created = api.calls.find((c) => c.method === 'POST' && c.path === '/businesses');
    expect(created.body).toEqual({
      name: 'Test Shop',
      category: 'Fashion & Clothing',
      phone: null,
    });
    expect(created.headers['X-CSRF-Token']).toBe('csrf-test-token');
    expect(router.state.location.pathname).toMatch(/^\/app\/\d+\/overview$/);
  });
});

describe('business list', () => {
  it('lists the real memberships with the role in each', async () => {
    renderRoute('/businesses');
    const list = await screen.findByRole('list');
    const items = within(list).getAllByRole('link');
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringMatching(/Dhaka Threads.*Owner/),
      expect.stringMatching(/Gadget Haat BD.*Manager/),
      expect.stringMatching(/Bazar Basket.*Viewer/),
    ]);
  });

  it('creates a business from the dialog and opens it', async () => {
    const user = userEvent.setup();
    const api = mockApi();
    const { router } = renderRoute('/businesses?create=1');
    const dialog = await screen.findByRole('dialog', { name: 'Create a business' });
    await user.click(within(dialog).getByRole('button', { name: /create business/i }));
    expect(within(dialog).getByText('Enter the business name.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Business name'), 'New Shop');
    await user.click(within(dialog).getByRole('button', { name: /create business/i }));
    await screen.findByRole('button', { name: /current business: new shop/i });
    expect(router.state.location.pathname).toMatch(/^\/app\/\d+\/overview$/);
    expect(api.calls.filter((c) => c.method === 'POST' && c.path === '/businesses')).toHaveLength(
      1,
    );
  });

  it('shows an empty state when the user has no businesses', async () => {
    mockApi({ businesses: [] });
    renderRoute('/businesses');
    expect(await screen.findByRole('heading', { name: 'No businesses yet' })).toBeInTheDocument();
  });
});

describe('business screens', () => {
  it('shows real overview figures and no invented sales data', async () => {
    renderRoute('/app/101/overview');
    expect(await screen.findByText('Active team members')).toBeInTheDocument();
    expect(screen.getByText('Pending invitations')).toBeInTheDocument();
    expect(screen.getByText(/operational figures are live/i)).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /revenue/i })).not.toBeInTheDocument();
  });

  it('hides owner-only figures from a viewer', async () => {
    renderRoute('/app/103/overview');
    expect(await screen.findByText('Active team members')).toBeInTheDocument();
    expect(screen.queryByText('Pending invitations')).not.toBeInTheDocument();
  });

  it('shows the real empty orders state', async () => {
    renderRoute('/app/101/orders');
    await screen.findByRole('heading', { level: 1, name: 'Orders' });
    expect(await screen.findByRole('heading', { name: 'No orders yet' })).toBeInTheDocument();
  });

  it('shows local connection instructions when no Page is connected', async () => {
    mockApi({ messenger: { setupAvailable: true } });
    renderRoute('/app/101/inbox');
    expect(
      await screen.findByRole('heading', { name: 'Connect a Facebook Page' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/npm run messenger:connect/i)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Messages' })).not.toBeInTheDocument();
  });

  it('syncs, sends human replies and changes conversation status through the API', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      messenger: {
        setupAvailable: true,
        channels: [
          { id: 'channel-1', pageId: '12345', pageName: 'Test Page', status: 'connected' },
        ],
        conversations: [
          {
            id: 'conversation-1',
            status: 'open',
            contactName: 'Test Customer',
            unreadCount: 1,
            lastMessageAt: '2026-12-01T10:00:00.000Z',
            latestText: 'Hi, can you help?',
            latestDirection: 'inbound',
            pageName: 'Test Page',
          },
        ],
        messages: {
          'conversation-1': [
            {
              id: 'message-1',
              direction: 'inbound',
              text: 'Hi, can you help?',
              senderName: 'Test Customer',
              sentAt: '2026-12-01T10:00:00.000Z',
              deliveryStatus: 'received',
            },
          ],
        },
      },
    });

    renderRoute('/app/101/inbox');
    expect(await screen.findByRole('list', { name: 'Messages' })).toBeInTheDocument();

    await user.type(
      screen.getByRole('textbox', { name: 'Reply to Test Customer' }),
      'Yes, I can help.',
    );
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findAllByText('Yes, I can help.')).toHaveLength(2);
    const send = api.calls.find(
      (call) =>
        call.method === 'POST' &&
        call.path === '/businesses/101/conversations/conversation-1/messages',
    );
    expect(send.body).toMatchObject({ text: 'Yes, I can help.' });
    expect(send.body.clientRequestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );

    await user.click(screen.getByRole('button', { name: 'Resolve' }));
    expect(await screen.findByRole('button', { name: 'Reopen' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sync now' }));
    expect(
      api.calls.some(
        (call) => call.method === 'POST' && call.path === '/businesses/101/channels/channel-1/sync',
      ),
    ).toBe(true);
  });

  it('shows sent, delivered and seen only as Facebook reported them', async () => {
    const outbound = (id, deliveryStatus) => ({
      id,
      direction: 'outbound',
      text: `Reply ${id}`,
      senderName: 'Rafiq Islam',
      sentAt: '2026-12-01T10:00:00.000Z',
      deliveryStatus,
    });
    mockApi({
      messenger: {
        channels: [
          { id: 'channel-1', pageId: '12345', pageName: 'Test Page', status: 'connected' },
        ],
        conversations: [
          {
            id: 'conversation-receipts',
            status: 'open',
            contactName: 'Test Customer',
            unreadCount: 0,
            lastMessageAt: '2026-12-01T10:00:00.000Z',
            latestText: 'Hi',
            latestDirection: 'inbound',
            pageName: 'Test Page',
          },
        ],
        messages: {
          'conversation-receipts': [
            outbound('a', 'accepted'),
            outbound('b', 'delivered'),
            outbound('c', 'read'),
          ],
        },
      },
    });
    renderRoute('/app/101/inbox');
    expect(await screen.findByText(/Sent to Facebook/)).toBeInTheDocument();
    expect(screen.getByText(/· Delivered/)).toBeInTheDocument();
    expect(screen.getByText(/· Seen/)).toBeInTheDocument();
    expect(screen.queryByText(/check the conversation in meta/i)).not.toBeInTheDocument();
  });

  it('requires an explicit Meta check before another reply after an ambiguous send', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      messenger: {
        channels: [
          { id: 'channel-1', pageId: '12345', pageName: 'Test Page', status: 'connected' },
        ],
        conversations: [
          {
            id: 'conversation-unknown',
            status: 'open',
            contactName: 'Test Customer',
            unreadCount: 0,
            lastMessageAt: '2026-12-01T10:00:00.000Z',
            latestText: 'Hi',
            latestDirection: 'inbound',
            pageName: 'Test Page',
            hasUnknownDelivery: true,
            unknownDeliveryText: 'Previous reply',
            unknownDeliveryAt: '2026-12-01T10:00:00.000Z',
          },
        ],
        messages: {
          'conversation-unknown': [
            {
              id: 'unknown-message',
              direction: 'outbound',
              text: 'Previous reply',
              senderName: 'Rafiq Islam',
              sentAt: '2026-12-01T10:00:00.000Z',
              deliveryStatus: 'unknown',
            },
          ],
        },
      },
      routes: {
        'POST /businesses/101/conversations/conversation-unknown/messages': () => [
          502,
          'MESSAGE_DELIVERY_UNKNOWN',
        ],
      },
    });
    const first = renderRoute('/app/101/inbox');
    let reply = await screen.findByRole('textbox', { name: 'Reply to Test Customer' });
    await screen.findByText(/delivery unknown/i);
    expect(reply).toBeDisabled();
    expect(screen.getByText(/check the conversation in meta/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Previous reply/).length).toBeGreaterThan(1);

    await user.click(screen.getByRole('button', { name: 'I checked in Meta' }));
    await waitFor(() => expect(reply).toBeEnabled());
    expect(
      api.calls.filter(
        (call) =>
          call.method === 'POST' &&
          call.path ===
            '/businesses/101/conversations/conversation-unknown/unknown-delivery/acknowledge',
      ),
    ).toHaveLength(1);
    expect(screen.queryByText(/check the conversation in meta/i)).not.toBeInTheDocument();

    // The review is saved server-side: a fresh mount (reload) does not bring the banner back.
    first.unmount();
    renderRoute('/app/101/inbox');
    reply = await screen.findByRole('textbox', { name: 'Reply to Test Customer' });
    await screen.findByText(/checked in Meta/i);
    expect(reply).toBeEnabled();
    expect(screen.queryByText(/check the conversation in meta/i)).not.toBeInTheDocument();
    await user.type(reply, 'A new reply');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText('MESSAGE_DELIVERY_UNKNOWN');
    expect(
      api.calls.filter(
        (call) =>
          call.method === 'POST' &&
          call.path === '/businesses/101/conversations/conversation-unknown/messages',
      ),
    ).toHaveLength(1);
  });

  it('never shows an integration as connected', async () => {
    renderRoute('/app/101/integrations');
    await screen.findByRole('heading', { level: 1, name: 'Integrations' });
    expect(screen.queryByText(/^connected$/i)).not.toBeInTheDocument();
    expect(await screen.findByText('Not connected')).toBeInTheDocument();
    for (const button of screen.getAllByRole('button', { name: /^connect/i })) {
      expect(button).toHaveAttribute('aria-disabled', 'true');
    }
  });

  it('keeps the AI auto-pilot off and locked by default in AI settings', async () => {
    const user = userEvent.setup();
    renderRoute('/app/101/ai');
    await user.click(await screen.findByRole('tab', { name: 'Settings' }));
    const autopilot = screen.getByRole('switch', { name: 'AI auto-pilot' });
    expect(autopilot).not.toBeChecked();
    expect(autopilot).toBeDisabled();
  });

  it('renders the role matrix from the permission table', async () => {
    renderRoute('/app/101/team');
    const matrix = await screen.findByRole('table', { name: 'Page access by role' });
    const teamRow = within(matrix).getByRole('row', { name: /^team/i });
    expect(within(teamRow).getAllByLabelText('Allowed')).toHaveLength(2);
  });
});
