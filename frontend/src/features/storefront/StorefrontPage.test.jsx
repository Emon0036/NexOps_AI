import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi } from '../../test/mockApi.js';
import { renderRoute } from '../../test/renderRoute.jsx';
import { accentTextColor, contrastRatio, imageProblem } from './storefrontApi.js';

const fresh = {
  storefront: null,
  suggestion: { slug: 'dhaka-threads', displayName: 'Dhaka Threads' },
  currency: 'BDT',
  catalog: { active: 2, visible: 0 },
};

function saved(overrides = {}) {
  return {
    ...fresh,
    storefront: {
      slug: 'dhaka-threads',
      status: 'draft',
      publishedAt: null,
      displayName: 'Dhaka Threads',
      tagline: null,
      heroTitle: null,
      heroBody: null,
      accentColor: '#214d40',
      accentText: '#ffffff',
      accentContrastOnWhite: 9.6,
      logo: null,
      hero: null,
      contactEmail: null,
      contactPhone: null,
      contactAddress: null,
      shippingPolicy: null,
      returnsPolicy: null,
      privacyPolicy: null,
      freeDeliveryMin: null,
      deliveryOptions: [{ id: '1', label: 'Inside Dhaka', fee: '60.00', eta: null }],
      aiChatEnabled: false,
      updatedAt: '2026-12-17T10:00:00.000Z',
      ...overrides,
    },
  };
}

const products = {
  items: [
    {
      id: '7',
      name: 'Indigo Panjabi',
      sku: 'DT-IND-M',
      category: 'Panjabi',
      price: '2450.00',
      stockQty: 9,
      status: 'active',
      slug: null,
      visible: false,
      publishedAt: null,
      images: [],
    },
  ],
  total: 1,
  page: 1,
  pageSize: 20,
};

describe('storefront admin', () => {
  it('lets an owner set up, save and publish the store', async () => {
    const calls = [];
    let state = fresh;
    mockApi({
      routes: {
        'GET /businesses/101/storefront': () => [200, state],
        'PUT /businesses/101/storefront': ({ body }) => {
          calls.push(['PUT', body]);
          state = saved({ accentColor: body.accentColor });
          return [200, state];
        },
        'PATCH /businesses/101/storefront/status': ({ body }) => {
          calls.push(['PATCH', body]);
          state = saved({ status: body.status, publishedAt: '2026-12-17T10:05:00.000Z' });
          return [200, state];
        },
      },
    });
    const user = userEvent.setup();
    renderRoute('/app/101/storefront');

    expect(await screen.findByRole('heading', { name: 'Set up your store' })).toBeInTheDocument();
    expect(screen.getByLabelText('Store address')).toHaveValue('dhaka-threads');
    expect(screen.queryByRole('button', { name: 'Publish store' })).not.toBeInTheDocument();

    const accent = screen.getByLabelText('Accent colour');
    await user.clear(accent);
    await user.type(accent, '#214d40');
    await user.type(screen.getAllByLabelText('Fee')[0], '60');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await screen.findByRole('heading', { name: 'Your store is a draft' });
    expect(calls[0][1]).toMatchObject({
      slug: 'dhaka-threads',
      accentColor: '#214d40',
      logoMediaId: null,
      deliveryOptions: [{ label: 'Standard delivery', fee: '60', eta: '' }],
      aiChatEnabled: false,
    });

    await user.click(screen.getByRole('button', { name: 'Publish store' }));
    expect(
      await screen.findByRole('heading', { name: 'Your store is published' }),
    ).toBeInTheDocument();
    expect(calls[1]).toEqual(['PATCH', { status: 'published' }]);
    expect(screen.getAllByText(/\/store\/dhaka-threads$/).length).toBeGreaterThan(0);
  });

  it('shows managers the settings read-only and lets them publish products', async () => {
    const patches = [];
    mockApi({
      routes: {
        'GET /businesses/102/storefront': () => [200, saved()],
        'GET /businesses/102/storefront/products': () => [200, products],
        'PATCH /businesses/102/storefront/products/7': ({ body }) => {
          patches.push(body);
          return [
            200,
            { product: { ...products.items[0], visible: true, slug: 'indigo-panjabi' } },
          ];
        },
      },
    });
    const user = userEvent.setup();
    renderRoute('/app/102/storefront');

    expect(
      await screen.findByText(/Only the business owner can change store settings/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Store address')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Publish store' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /Products/ }));
    const toggle = await screen.findByRole('switch', { name: 'Show Indigo Panjabi in the store' });
    expect(screen.getByText('৳2,450')).toBeInTheDocument();
    await user.click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    expect(patches).toEqual([{ visible: true }]);
    expect(screen.getByText('indigo-panjabi')).toBeInTheDocument();
  });

  it('warns about accents that are hard to read', async () => {
    mockApi({ routes: { 'GET /businesses/101/storefront': () => [200, saved()] } });
    const user = userEvent.setup();
    renderRoute('/app/101/storefront');
    const accent = await screen.findByLabelText('Accent colour');
    expect(screen.queryByText(/hard to read as text/)).not.toBeInTheDocument();
    await user.clear(accent);
    await user.type(accent, '#f5d90a');
    expect(screen.getByText(/hard to read as text/)).toBeInTheDocument();
  });
});

describe('storefront helpers', () => {
  it('picks readable button text and checks images before upload', () => {
    expect(accentTextColor('#603547')).toBe('#ffffff');
    expect(accentTextColor('#f5d90a')).toBe('#111111');
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(imageProblem({ type: 'image/svg+xml', size: 10 })).toMatch(/JPEG, PNG or WebP/);
    expect(imageProblem({ type: 'image/png', size: 6 * 1024 * 1024 })).toMatch(/5 MB/);
    expect(imageProblem({ type: 'image/webp', size: 1000 })).toBeNull();
  });
});
