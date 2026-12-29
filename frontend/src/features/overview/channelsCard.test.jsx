import { cleanup, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi } from '../../test/mockApi.js';
import { renderRoute } from '../../test/renderRoute.jsx';

const calls = (api, method, path) =>
  api.calls.filter((call) => call.method === method && call.path === path);

describe('Connected channels card', () => {
  it('shows the real connected Facebook Page on the overview', async () => {
    mockApi({
      messenger: {
        channels: [
          {
            id: '1',
            platform: 'facebook',
            pageId: '555',
            pageName: 'Noksha Page',
            status: 'connected',
            lastSyncedAt: null,
            webhookSubscribed: true,
          },
        ],
      },
    });
    renderRoute('/app/101/overview');
    const list = await screen.findByRole('list', { name: 'Connected channels' });
    expect(await within(list).findByText('Noksha Page')).toBeInTheDocument();
    expect(within(list).getByText('Connected')).toBeInTheDocument();
    expect(within(list).getByText('Facebook Messenger · live messages on')).toBeInTheDocument();
    expect(within(list).queryByText(/later phase/i)).not.toBeInTheDocument();
  });

  it('says not connected and links the owner to Integrations when no Page is connected', async () => {
    mockApi();
    renderRoute('/app/101/overview');
    const list = await screen.findByRole('list', { name: 'Connected channels' });
    expect(await within(list).findByText('Not connected')).toBeInTheDocument();
    expect(within(list).getByRole('link', { name: 'Connect a Facebook Page' })).toHaveAttribute(
      'href',
      '/app/101/integrations',
    );
  });

  it('is not requested for a viewer', async () => {
    mockApi();
    renderRoute('/app/101/overview');
    await screen.findByRole('list', { name: 'Connected channels' });

    cleanup();
    const viewerApi = mockApi();
    renderRoute('/app/103/overview');
    expect(await screen.findByText('Your role')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Connected channels' })).not.toBeInTheDocument();
    expect(calls(viewerApi, 'GET', '/businesses/103/channels')).toHaveLength(0);
  });
});
