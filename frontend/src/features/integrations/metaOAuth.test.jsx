import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockApi } from '../../test/mockApi.js';
import { renderRoute } from '../../test/renderRoute.jsx';
import { leaveApp } from '../../shared/lib/leaveApp.js';

vi.mock('../../shared/lib/leaveApp.js', () => ({ leaveApp: vi.fn() }));

const state = (letter) => letter.repeat(43);
const DIALOG = 'https://www.facebook.com/v27.0/dialog/oauth?client_id=1&state=x';
const PAGE = { id: '555', name: 'Dhaka Threads Page', connection: 'available' };
const posts = (api, path) =>
  api.calls.filter((call) => call.method === 'POST' && call.path === path);

beforeEach(() => {
  vi.mocked(leaveApp).mockClear();
});

describe('Integrations: Facebook Messenger', () => {
  it('shows Messenger as not connected and unavailable when Facebook login is not configured', async () => {
    mockApi();
    renderRoute('/app/101/integrations');
    expect(await screen.findByText('Not connected')).toBeInTheDocument();
    expect(screen.queryByText(/^connected$/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Connect Facebook Messenger' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('starts the owner login and leaves only for Facebook’s dialog', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      messenger: { oauthAvailable: true },
      routes: {
        'POST /businesses/101/channels/meta/oauth': () => [
          201,
          { authorizationUrl: DIALOG, expiresAt: '2026-12-12T10:10:00.000Z' },
        ],
      },
    });
    renderRoute('/app/101/integrations');
    await user.click(await screen.findByRole('button', { name: 'Connect with Facebook' }));
    await waitFor(() => expect(leaveApp).toHaveBeenCalledWith(DIALOG));
    expect(posts(api, '/businesses/101/channels/meta/oauth')).toHaveLength(1);
  });

  it('refuses to navigate to a non-Facebook login URL', async () => {
    const user = userEvent.setup();
    mockApi({
      messenger: { oauthAvailable: true },
      routes: {
        'POST /businesses/101/channels/meta/oauth': () => [
          201,
          { authorizationUrl: 'https://evil.example/dialog', expiresAt: '2026-12-12T10:10:00Z' },
        ],
      },
    });
    renderRoute('/app/101/integrations');
    await user.click(await screen.findByRole('button', { name: 'Connect with Facebook' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Unexpected login URL.');
    expect(leaveApp).not.toHaveBeenCalled();
  });

  it('shows a real connected Page from the API', async () => {
    mockApi({
      messenger: {
        oauthAvailable: true,
        channels: [
          {
            id: '9',
            platform: 'facebook_messenger',
            pageId: '555',
            pageName: 'Dhaka Threads Page',
            status: 'connected',
            lastSyncedAt: null,
            webhookSubscribed: true,
          },
        ],
      },
    });
    renderRoute('/app/101/integrations');
    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(screen.getByText('Dhaka Threads Page')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reconnect with Facebook' })).toBeEnabled();
  });
});

describe('Facebook login callback page', () => {
  it('relays the code once, removes it from the URL, and connects the chosen Page', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      routes: {
        'POST /oauth/meta/callback': ({ body }) => {
          expect(body).toEqual({ state: state('a'), code: 'the-code' });
          return [
            200,
            {
              outcome: 'authorized',
              businessId: '101',
              flowId: '77',
              expiresAt: '2026-12-12T10:10:00.000Z',
              pages: [PAGE, { id: '556', name: 'Elsewhere Page', connection: 'other' }],
            },
          ];
        },
        'POST /businesses/101/channels/meta/oauth/77/pages': ({ body }) => {
          expect(body).toEqual({ pageId: '555' });
          return [
            201,
            {
              channel: {
                id: '9',
                pageId: '555',
                pageName: PAGE.name,
                status: 'connected',
                webhookSubscribed: true,
              },
            },
          ];
        },
      },
    });
    const { router } = renderRoute(`/oauth/meta/callback?code=the-code&state=${state('a')}`);
    expect(await screen.findByText('Choose the Page for this business')).toBeInTheDocument();
    expect(router.state.location.search).toBe('');
    expect(posts(api, '/oauth/meta/callback')).toHaveLength(1);
    expect(screen.getByRole('radio', { name: /Elsewhere Page/ })).toBeDisabled();
    const mine = screen.getByRole('radio', { name: /Dhaka Threads Page/ });
    expect(mine).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Connect Page' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/app/101/inbox'));
  });

  it('explains what to do when every Page is connected to another business', async () => {
    mockApi({
      routes: {
        'POST /oauth/meta/callback': () => [
          200,
          {
            outcome: 'authorized',
            businessId: '101',
            flowId: '78',
            expiresAt: '2026-12-12T10:10:00.000Z',
            pages: [
              { id: '556', name: 'Elsewhere Page', connection: 'other' },
              { id: '557', name: 'Second Elsewhere Page', connection: 'other' },
            ],
          },
        ],
      },
    });
    renderRoute(`/oauth/meta/callback?code=c&state=${state('e')}`);
    expect(await screen.findByText('No Page is free to connect')).toBeInTheDocument();
    expect(screen.getByText(/only one NexOps business/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Connect Page' })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute(
      'href',
      '/app/101/integrations',
    );
  });

  it('does not show the no-free-Page note when a Page can be chosen', async () => {
    mockApi({
      routes: {
        'POST /oauth/meta/callback': () => [
          200,
          { outcome: 'authorized', businessId: '101', flowId: '79', pages: [PAGE] },
        ],
      },
    });
    renderRoute(`/oauth/meta/callback?code=c&state=${state('f')}`);
    expect(await screen.findByText('Choose the Page for this business')).toBeInTheDocument();
    expect(screen.queryByText('No Page is free to connect')).not.toBeInTheDocument();
  });

  it('explains a cancelled login and links back to Integrations', async () => {
    const api = mockApi({
      routes: {
        'POST /oauth/meta/callback': ({ body }) => {
          expect(body).toEqual({
            state: state('b'),
            error: 'access_denied',
            errorReason: 'user_denied',
            errorDescription: 'Permissions error',
          });
          return [200, { outcome: 'declined', businessId: '101' }];
        },
      },
    });
    renderRoute(
      `/oauth/meta/callback?error=access_denied&error_reason=user_denied&error_description=Permissions+error&state=${state('b')}`,
    );
    expect(await screen.findByText('Facebook connection cancelled')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Integrations' })).toHaveAttribute(
      'href',
      '/app/101/integrations',
    );
    expect(posts(api, '/oauth/meta/callback')).toHaveLength(1);
  });

  it('lists permissions the owner did not grant', async () => {
    mockApi({
      routes: {
        'POST /oauth/meta/callback': () => [
          200,
          {
            outcome: 'permissions_missing',
            businessId: '101',
            missingPermissions: ['pages_messaging'],
          },
        ],
      },
    });
    renderRoute(`/oauth/meta/callback?code=c&state=${state('c')}`);
    expect(await screen.findByText('Some permissions were not granted')).toBeInTheDocument();
    expect(screen.getByText(/Missing: pages_messaging/)).toBeInTheDocument();
  });

  it('does not call the API for an incomplete redirect', async () => {
    const api = mockApi();
    renderRoute('/oauth/meta/callback?code=c&state=bad');
    expect(await screen.findByText('This connection link is incomplete')).toBeInTheDocument();
    expect(posts(api, '/oauth/meta/callback')).toHaveLength(0);
  });

  it('shows the server’s reason when the state is rejected', async () => {
    mockApi({
      routes: {
        'POST /oauth/meta/callback': () => [
          400,
          {
            error: {
              code: 'OAUTH_STATE_INVALID',
              message: 'This Facebook connection link is invalid or was already used.',
              requestId: 'r',
            },
          },
        ],
      },
    });
    renderRoute(`/oauth/meta/callback?code=c&state=${state('d')}`);
    expect(await screen.findByText('Facebook connection failed')).toBeInTheDocument();
    expect(screen.getByText(/invalid or was already used/)).toBeInTheDocument();
  });
});

describe('Inbox setup', () => {
  it('offers Facebook login to the owner only', async () => {
    mockApi({ messenger: { oauthAvailable: true } });
    const owner = renderRoute('/app/101/inbox');
    expect(await screen.findByRole('button', { name: 'Connect with Facebook' })).toBeEnabled();
    owner.unmount();

    mockApi({ messenger: { oauthAvailable: true } });
    renderRoute('/app/102/inbox');
    expect(await screen.findByText(/no connected Facebook Page yet/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Connect with Facebook' })).not.toBeInTheDocument();
  });
});
