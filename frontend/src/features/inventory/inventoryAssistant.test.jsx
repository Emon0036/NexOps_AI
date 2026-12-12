import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi } from '../../test/mockApi.js';
import { renderRoute } from '../../test/renderRoute.jsx';

const ALERTS = [
  {
    productId: '7',
    name: 'Classic Beige Sweatshirt',
    sku: 'NK-SW-001',
    stockQty: 0,
    lowStockAt: 5,
    level: 'out_of_stock',
  },
  {
    productId: '9',
    name: 'Winter Bomber Jacket',
    sku: 'NK-JK-002',
    stockQty: 3,
    lowStockAt: 5,
    level: 'low_stock',
  },
];
const calls = (api, method, path) =>
  api.calls.filter((call) => call.method === method && call.path === path);

describe('Stock alerts', () => {
  it('shows exact out-of-stock and low-stock alerts on the owner overview', async () => {
    mockApi({ alerts: ALERTS });
    renderRoute('/app/101/overview');
    const list = await screen.findByRole('list', { name: 'Stock alerts' });
    expect(within(list).getByText('Classic Beige Sweatshirt')).toBeInTheDocument();
    expect(within(list).getByText('Out of stock')).toBeInTheDocument();
    expect(within(list).getByText('3 left · alert at 5')).toBeInTheDocument();
    expect(screen.getByText('1 out of stock')).toBeInTheDocument();
    expect(screen.getByText('1 low')).toBeInTheDocument();
  });

  it('says when nothing needs restocking, and is not requested for a viewer', async () => {
    const api = mockApi();
    renderRoute('/app/101/overview');
    expect(
      await screen.findByText('Every active product is above its low-stock level.'),
    ).toBeInTheDocument();

    cleanup();
    const viewerApi = mockApi({ alerts: ALERTS });
    renderRoute('/app/103/overview');
    expect(await screen.findByText('Your role')).toBeInTheDocument();
    expect(calls(viewerApi, 'GET', '/businesses/103/inventory/alerts')).toHaveLength(0);
    expect(calls(api, 'GET', '/businesses/101/inventory/alerts').length).toBeGreaterThan(0);
  });
});

describe('Owner inventory assistant', () => {
  it(
    'lets the owner ask a question and shows the answer with its sources, changing nothing',
    { timeout: 20_000 },
    async () => {
      const user = userEvent.setup();
      const api = mockApi({
        alerts: ALERTS,
        ai: {
          available: true,
          disclosureAccepted: true,
          answer: {
            reply: 'Classic Beige Sweatshirt is out of stock. Suggestion: restock it first.',
            needsHuman: false,
            reason: 'From the stock alerts.',
            sources: [{ type: 'product', id: '7', label: 'Classic Beige Sweatshirt' }],
            generatedAt: '2026-12-13T10:00:00.000Z',
          },
        },
      });
      renderRoute('/app/101/ai');
      await user.click(await screen.findByRole('tab', { name: 'Ask AI' }));
      await user.click(screen.getByRole('button', { name: 'What should I restock first?' }));
      await user.click(screen.getByRole('button', { name: 'Ask AI' }));

      const answers = await screen.findByRole('list', { name: 'AI answers' });
      expect(
        within(answers).getByText(
          'Classic Beige Sweatshirt is out of stock. Suggestion: restock it first.',
        ),
      ).toBeInTheDocument();
      expect(within(answers).getByText('Based on: Classic Beige Sweatshirt')).toBeInTheDocument();
      expect(calls(api, 'POST', '/businesses/101/ai/assistant')[0].body).toEqual({
        question: 'What should I restock first?',
      });
      expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveValue('');
      // Read-only: the only write is the question itself.
      expect(api.calls.filter((call) => call.method !== 'GET').map((call) => call.path)).toEqual(
        expect.arrayContaining(['/businesses/101/ai/assistant']),
      );
      expect(
        api.calls.filter(
          (call) =>
            call.method !== 'GET' &&
            !call.path.endsWith('/ai/assistant') &&
            !call.path.startsWith('/auth'),
        ),
      ).toEqual([]);
      expect(screen.getByRole('list', { name: 'Stock alerts' })).toBeInTheDocument();
    },
  );

  it('shows a clear error when AI is unavailable, and has no Ask tab for a manager', async () => {
    const user = userEvent.setup();
    mockApi({ ai: { available: false } });
    renderRoute('/app/101/ai');
    await user.click(await screen.findByRole('tab', { name: 'Ask AI' }));
    await user.type(screen.getByRole('textbox', { name: 'Your question' }), 'Stock?');
    await user.click(screen.getByRole('button', { name: 'Ask AI' }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());

    cleanup();
    mockApi({ ai: { available: true } });
    renderRoute('/app/102/ai');
    expect(await screen.findByRole('tab', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Ask AI' })).not.toBeInTheDocument();
  });
});
