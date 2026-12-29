import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi } from '../../test/mockApi.js';
import { renderRoute } from '../../test/renderRoute.jsx';

const store = {
  provider: 'woo',
  enabled: true,
  publicId: 'a0000000-0000-4000-8000-000000000000',
  origin: 'https://shop.example.org',
  lastSync: null,
  mappings: [
    {
      remoteId: '60',
      variantId: '61',
      sku: 'OUD',
      name: 'Oud Attar',
      localSku: 'OUD',
      status: 'active',
      sourceName: 'Elora',
      problem: 'grant_ended',
    },
  ],
  events: [
    {
      id: 1,
      remoteId: '901',
      version: '2026-12-01T10:00:00.000Z',
      state: 'failed',
      attempts: 1,
      failure: 'GRANT_ENDED',
      retryAt: null,
    },
  ],
  counts: { failed: 1, review: 0, queued: 0 },
};

describe('External stores', () => {
  it('opens a product’s variants, maps one, explains conflicts and checks missed orders', async () => {
    const user = userEvent.setup();
    const posts = [];
    const hash = 'a'.repeat(64);
    mockApi({
      routes: {
        'GET /businesses/101/external-stores': () => [
          200,
          { configured: true, wooAvailable: true, connections: [store] },
        ],
        'POST /businesses/101/external-stores': ({ body }) => {
          posts.push(body);
          if (body.action === 'sweep')
            return [200, { received: 1, duplicates: 2, rejected: 1, more: false }];
          if (body.action === 'map') return [200, { productId: '9' }];
          const variant = (variantId, name, rest) => ({
            id: '50',
            variantId,
            name,
            sku: name,
            price: '900.00',
            preview: hash,
            ...rest,
          });
          return [
            200,
            {
              products: body.productId
                ? [
                    variant('51', 'P-M', { decision: 'map', local: 'Panjabi M' }),
                    variant('52', 'P-L', { decision: 'conflict', reason: 'ambiguous' }),
                  ]
                : [{ id: '50', name: 'Panjabi', decision: 'variants' }],
            },
          ];
        },
      },
    });
    renderRoute('/app/101/integrations');

    expect(await screen.findByText(/60 \/ 61 → Oud Attar · OUD · stock from Elora/)).toBeVisible();
    expect(screen.getByText(/No longer shared with this store/)).toBeInTheDocument();
    expect(screen.getByText('1 order failed.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Preview products' }));
    await user.click(await screen.findByRole('button', { name: 'Show variants of Panjabi' }));
    expect(await screen.findByText('Variants of Panjabi')).toBeInTheDocument();
    expect(screen.getByText('Two items in your store have this SKU')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirm match' }));
    expect(await screen.findByText('Product mapping saved.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Check recent orders' }));
    expect(
      await screen.findByText('1 order fetched, 2 already received, 1 not supported.'),
    ).toBeInTheDocument();
    expect(posts).toEqual([
      { provider: 'woo', action: 'preview', page: 1 },
      { provider: 'woo', action: 'preview', page: 1, productId: '50' },
      { provider: 'woo', action: 'map', id: '50', variantId: '51', preview: hash, mode: 'map' },
      { provider: 'woo', action: 'sweep', page: 1 },
    ]);
  });
});
