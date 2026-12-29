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

describe('Business copilot', () => {
  it('clears the answer and question across tenants and preserves the filtered source link', async () => {
    const user = userEvent.setup();
    mockApi();
    const { router } = renderRoute('/app/101/ai?tab=ask&context=orders');
    expect(await screen.findByRole('textbox', { name: 'Your question' })).toHaveValue(
      'Which orders are pending?',
    );
    await user.click(screen.getByRole('button', { name: 'আজ কত টাকার অর্ডার এসেছে?' }));
    await user.click(screen.getByRole('button', { name: 'Ask AI' }));
    expect(await screen.findByText(/AI commentary is off/)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'View orders' })[0]).toHaveAttribute(
      'href',
      '/app/101/orders?from=2026-12-13&to=2026-12-13&scope=eligible',
    );
    await router.navigate('/app/102/ai?tab=ask');
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveValue(''),
    );
    expect(screen.queryByText(/AI commentary is off/)).not.toBeInTheDocument();
  });
});
describe('Copilot breakdowns', () => {
  const answerWith = (report) =>
    mockApi({
      routes: {
        'POST /businesses/101/ai/copilot': () => [
          200,
          {
            asOf: '2026-12-13T10:00:00.000Z',
            from: '2026-12-13',
            to: '2026-12-13',
            currency: 'BDT',
            ai: 'off',
            ...report,
          },
        ],
      },
    });
  const ask = async (question) => {
    const user = userEvent.setup();
    renderRoute('/app/101/ai?tab=ask');
    await user.type(await screen.findByRole('textbox', { name: 'Your question' }), question);
    await user.click(screen.getByRole('button', { name: 'Ask AI' }));
    await screen.findByText(/AI commentary is off/);
  };

  it('links alerts and rows to exactly the orders they counted', async () => {
    answerWith({
      topic: 'channels',
      metrics: { orders: 3, orderValue: '300.00', collected: '0.00' },
      rows: [
        {
          source: 'storefront',
          label: 'Elora',
          page: true,
          orders: 2,
          amount: '200.00',
          collected: '0.00',
          filter: { scope: 'eligible', source: 'storefront', referral: '7' },
        },
      ],
      categories: [{ label: null, units: 3, amount: '300.00' }],
    });
    await ask('Sales by Page');
    expect(
      screen.getByRole('link', { name: '3 orders are waiting to be confirmed' }),
    ).toHaveAttribute('href', '/app/101/orders?scope=eligible&status=pending');
    expect(screen.getByRole('link', { name: 'Page: Elora' })).toHaveAttribute(
      'href',
      '/app/101/orders?from=2026-12-13&to=2026-12-13&scope=eligible&source=storefront&referral=7',
    );
    expect(screen.getByRole('row', { name: 'No category 3 ৳300' })).toBeInTheDocument();
    expect(screen.getByText(/add up to the order value once/)).toBeInTheDocument();
  });

  it('says profit is incomplete when a supplier’s costs are hidden', async () => {
    answerWith({
      topic: 'finance',
      costGap: 'restricted',
      partlyReturned: 1,
      metrics: { revenue: '900.00', paidCount: 1, expenses: '0.00', cogs: null, profit: null },
    });
    await ask('Profit');
    expect(screen.getAllByText('Unavailable')).toHaveLength(2);
    expect(
      screen.getByText(/supplied by a business whose costs you cannot see/),
    ).toBeInTheDocument();
    expect(screen.getByText(/1 paid order had items returned/)).toBeInTheDocument();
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
      await user.click(screen.getByRole('button', { name: 'Inventory detail' }));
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

  it('shows a clear error when AI is unavailable, and limits managers to business reports', async () => {
    const user = userEvent.setup();
    mockApi({ ai: { available: false } });
    renderRoute('/app/101/ai');
    await user.click(await screen.findByRole('tab', { name: 'Ask AI' }));
    await user.click(screen.getByRole('button', { name: 'Inventory detail' }));
    await user.type(screen.getByRole('textbox', { name: 'Your question' }), 'Stock?');
    await user.click(screen.getByRole('button', { name: 'Ask AI' }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());

    cleanup();
    mockApi({ ai: { available: true } });
    renderRoute('/app/102/ai');
    expect(await screen.findByRole('tab', { name: 'Settings' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Ask AI' }));
    expect(screen.queryByRole('button', { name: 'Inventory detail' })).not.toBeInTheDocument();
  });
});
