import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockApi } from '../../test/mockApi.js';
import { renderRoute } from '../../test/renderRoute.jsx';
import { MAX_LINES, MAX_QTY, addToCart, cartKey, getCart } from './cart.js';

function storeDto(overrides = {}) {
  return {
    slug: 'elora',
    name: 'Elora Atelier',
    tagline: 'Hand-finished cotton from Dhaka',
    heroTitle: 'Summer cotton, cut slowly',
    heroBody: null,
    accentColor: '#7a2e3a',
    look: 'editorial',
    accentText: '#ffffff',
    logo: null,
    hero: null,
    contact: { email: 'hello@elora.test', phone: '+880 1700 000000', address: null },
    policies: { shipping: 'We ship in 3 days.', returns: null, privacy: null },
    delivery: {
      options: [{ id: '1', label: 'Inside Dhaka', fee: '60.00', eta: '1-2 days' }],
      freeDeliveryMin: null,
    },
    currency: 'BDT',
    aiChatEnabled: false,
    categories: ['Kurti', 'Saree'],
    ...overrides,
  };
}

const catalog = [
  { slug: 'rose-kurti', name: 'Rose Kurti', category: 'Kurti', price: '1850.00', inStock: true },
  {
    slug: 'jamdani-saree',
    name: 'Jamdani Saree',
    category: 'Saree',
    price: '6400.00',
    inStock: false,
  },
  { slug: 'mint-kurti', name: 'Mint Kurti', category: 'Kurti', price: '1600.00', inStock: true },
].map((p) => ({ ...p, currency: 'BDT', image: null }));

function storeApi({ store = storeDto(), products = catalog, onList } = {}) {
  const slug = store.slug;
  return {
    [`GET /storefronts/${slug}`]: () => [200, { store }],
    [`GET /storefronts/${slug}/products`]: ({ searchParams }) => {
      onList?.(searchParams);
      let rows = products;
      const slugs = searchParams.get('slugs');
      if (slugs) rows = rows.filter((p) => slugs.split(',').includes(p.slug));
      const search = searchParams.get('search')?.toLowerCase();
      if (search) rows = rows.filter((p) => p.name.toLowerCase().includes(search));
      const category = searchParams.get('category');
      if (category) rows = rows.filter((p) => p.category === category);
      return [200, { items: rows, total: rows.length, page: 1, pageSize: 24 }];
    },
    ...Object.fromEntries(
      products.map((p) => [
        `GET /storefronts/${slug}/products/${p.slug}`,
        () => [
          200,
          {
            product: {
              ...p,
              image: undefined,
              sku: p.slug.toUpperCase(),
              description: 'Soft cotton.\nMachine wash cold.',
              images: [],
            },
          },
        ],
      ]),
    ),
  };
}

beforeEach(() => {
  // jsdom has no scrolling; ScrollRestoration calls it on navigation.
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

describe('cart storage', () => {
  it('keeps one cart per store and ignores tampered entries', () => {
    addToCart('elora', 'rose-kurti', 2);
    addToCart('noksha', 'clay-vase');
    expect(getCart('elora')).toEqual([{ slug: 'rose-kurti', qty: 2 }]);
    expect(getCart('noksha')).toEqual([{ slug: 'clay-vase', qty: 1 }]);

    window.localStorage.setItem(
      cartKey('elora'),
      JSON.stringify([
        { slug: 'rose-kurti', qty: 99, price: '1' },
        { slug: '../admin', qty: 1 },
        { slug: 'rose-kurti', qty: 1 },
        'junk',
      ]),
    );
    // Only slug and a clamped quantity survive; a stored price is never read.
    expect(getCart('elora')).toEqual([{ slug: 'rose-kurti', qty: MAX_QTY }]);

    window.localStorage.setItem(cartKey('elora'), '{not json');
    expect(getCart('elora')).toEqual([]);
  });

  it('caps lines and quantities', () => {
    for (let i = 0; i < MAX_LINES; i += 1) expect(addToCart('elora', `item-${i}`)).toBe('added');
    expect(addToCart('elora', 'one-more')).toBe('full');
    addToCart('elora', 'item-0', MAX_QTY);
    expect(addToCart('elora', 'item-0')).toBe('max');
  });
});

describe('public storefront', () => {
  it('opens a published store without signing in', async () => {
    const { calls } = mockApi({ user: null, routes: storeApi() });
    renderRoute('/store/elora');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Summer cotton, cut slowly' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Rose Kurti')).toBeInTheDocument();
    expect(screen.getByText('Sold out')).toBeInTheDocument();
    expect(document.querySelector('.store')).toHaveAttribute('data-look', 'editorial');
    expect(document.title).toBe('Elora Atelier');
    // No signed-in request beyond the app's own session check.
    expect(calls.some((c) => c.path.startsWith('/businesses'))).toBe(false);
  });

  it('shows a clear message for a missing or unpublished store', async () => {
    mockApi({
      user: null,
      routes: { 'GET /storefronts/nowhere': () => [404, 'STORE_NOT_FOUND'] },
    });
    renderRoute('/store/nowhere');
    expect(
      await screen.findByRole('heading', { name: "This store isn't available" }),
    ).toBeInTheDocument();
  });

  it('searches and filters the catalog through the URL, and clears filters', async () => {
    const seen = [];
    mockApi({ user: null, routes: storeApi({ onList: (params) => seen.push(String(params)) }) });
    const user = userEvent.setup();
    const { router } = renderRoute('/store/elora/products?category=Kurti');

    expect(await screen.findByRole('heading', { level: 1, name: 'Kurti' })).toBeInTheDocument();
    expect(await screen.findByText('2 products')).toBeInTheDocument();
    expect(screen.queryByText('Jamdani Saree')).not.toBeInTheDocument();

    const search = screen.getAllByRole('searchbox', { name: 'Search products' })[0];
    await user.type(search, 'mint{Enter}');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Results for “mint”' }),
    ).toBeInTheDocument();
    expect(router.state.location.search).toBe('?q=mint');
    expect(await screen.findByText('1 product')).toBeInTheDocument();
    expect(seen.at(-1)).toBe('search=mint');

    await user.click(screen.getByRole('link', { name: 'Clear filters' }));
    expect(await screen.findByText('3 products')).toBeInTheDocument();
    expect(router.state.location.search).toBe('');
  });

  it('blocks adding a sold-out product and adds an in-stock one to this store only', async () => {
    mockApi({ user: null, routes: storeApi() });
    const user = userEvent.setup();
    const { router } = renderRoute('/store/elora/products/jamdani-saree');

    const soldOut = await screen.findByRole('button', { name: 'Sold out' });
    expect(soldOut).toBeDisabled();

    await act(() => router.navigate('/store/elora/products/rose-kurti'));
    await screen.findByRole('heading', { level: 1, name: 'Rose Kurti' });
    await user.click(screen.getByRole('button', { name: 'Increase quantity' }));
    await user.click(screen.getByRole('button', { name: 'Add to cart' }));

    const drawer = await screen.findByRole('dialog', { name: 'Your cart' });
    expect(await within(drawer).findByText('Rose Kurti')).toBeInTheDocument();
    // The line total and the subtotal.
    expect(within(drawer).getAllByText('৳3,700')).toHaveLength(2);
    expect(getCart('elora')).toEqual([{ slug: 'rose-kurti', qty: 2 }]);
    expect(getCart('noksha')).toEqual([]);
    expect(screen.getByRole('button', { name: 'Cart, 2 items' })).toBeInTheDocument();
  });

  it('refreshes cart prices and flags unavailable and sold-out items', async () => {
    addToCart('elora', 'rose-kurti', 1);
    addToCart('elora', 'jamdani-saree', 1);
    addToCart('elora', 'retired-shawl', 1);
    mockApi({ user: null, routes: storeApi() });
    const user = userEvent.setup();
    renderRoute('/store/elora/cart');

    expect(await screen.findByText('Item no longer available')).toBeInTheDocument();
    // Only the in-stock item counts towards the estimate.
    expect(screen.getByText('Estimated subtotal').nextElementSibling).toHaveTextContent('৳1,850');
    expect(screen.getByText(/Sold-out and unavailable items are not included/)).toBeInTheDocument();
    // Checkout waits until every line can be bought.
    expect(
      screen.getByText('Remove sold-out and unavailable items to check out.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Check out' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.queryByText('Item no longer available')).toBeNull());
    expect(getCart('elora').map((l) => l.slug)).toEqual(['rose-kurti', 'jamdani-saree']);
    await user.click(screen.getByRole('button', { name: /Remove Jamdani/ }));
    expect(await screen.findByRole('link', { name: 'Check out' })).toHaveAttribute(
      'href',
      '/store/elora/checkout',
    );
  });

  it('shows a product-not-found message inside the store', async () => {
    mockApi({
      user: null,
      routes: {
        ...storeApi(),
        'GET /storefronts/elora/products/gone': () => [404, 'PRODUCT_NOT_FOUND'],
      },
    });
    renderRoute('/store/elora/products/gone');
    expect(
      await screen.findByRole('heading', { name: "This product isn't available" }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Elora Atelier home' })).toBeInTheDocument();
  });

  it('links variants and sells items stocked by another business like any other', async () => {
    const family = {
      name: 'Midnight Oud',
      optionNames: ['Volume'],
      variants: [
        {
          slug: 'oud-50',
          options: { Volume: '50 ml' },
          price: '1500.00',
          inStock: true,
        },
        {
          slug: 'oud-100',
          options: { Volume: '100 ml' },
          price: '2400.00',
          inStock: false,
        },
      ],
    };
    mockApi({
      user: null,
      routes: {
        ...storeApi(),
        'GET /storefronts/elora/products/oud-50': () => [
          200,
          {
            product: {
              slug: 'oud-50',
              sku: 'EL-OUD-50',
              name: 'Midnight Oud 50 ml',
              category: 'Perfume',
              brand: null,
              description: null,
              price: '1500.00',
              currency: 'BDT',
              inStock: true,
              images: [],
              options: { Volume: '50 ml' },
              family,
            },
          },
        ],
      },
    });
    renderRoute('/store/elora/products/oud-50');
    expect(await screen.findByRole('heading', { name: 'Midnight Oud 50 ml' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '50 ml' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: /100 ml.*sold out/ })).toHaveAttribute(
      'href',
      '/store/elora/products/oud-100',
    );
    expect(screen.getByRole('button', { name: 'Add to cart' })).toBeEnabled();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Increase quantity' }));
    expect(screen.getByRole('link', { name: 'Buy now' })).toHaveAttribute(
      'href',
      '/store/elora/checkout?buy=oud-50&qty=2',
    );
  });
});

describe('store design', () => {
  const facets = {
    categories: [{ name: 'Kurti', count: 2, image: null }],
    brands: [
      { name: 'Aarong', count: 2 },
      { name: 'Noksha', count: 1 },
    ],
    maxPrice: '6400.00',
  };
  const withFacets = (options) => ({
    ...storeApi(options),
    'GET /storefronts/elora/facets': () => [200, facets],
  });

  it('filters by brand and stock through the URL and clears them together', async () => {
    const queries = [];
    mockApi({ user: null, routes: withFacets({ onList: (q) => queries.push(q) }) });
    const user = userEvent.setup();
    renderRoute('/store/elora/products');

    const filters = await screen.findByRole('complementary', { name: 'Filters' });
    await user.click(await within(filters).findByRole('radio', { name: 'Aarong' }));
    await user.click(within(filters).getByRole('checkbox', { name: 'In stock' }));
    await waitFor(() => {
      expect(queries.at(-1).get('brand')).toBe('Aarong');
      expect(queries.at(-1).get('inStock')).toBe('true');
    });
    expect(within(filters).getByText('2 active')).toBeInTheDocument();

    await user.click(within(filters).getByRole('link', { name: 'Clear all' }));
    expect(await within(filters).findByRole('radio', { name: 'Any brand' })).toBeChecked();
    expect(within(filters).getByRole('checkbox', { name: 'In stock' })).not.toBeChecked();
  });

  it('opens a quick view over the list and adds from it', async () => {
    mockApi({ user: null, routes: withFacets() });
    const user = userEvent.setup();
    renderRoute('/store/elora/products');

    await user.click(await screen.findByRole('button', { name: 'Quick view: Rose Kurti' }));
    const quick = await screen.findByRole('dialog', { name: 'Rose Kurti' });
    expect(await within(quick).findByText(/Machine wash cold/)).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Rose Kurti' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Quick view: Rose Kurti' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'Rose Kurti' })).getByRole('button', {
        name: 'Add to cart: Rose Kurti',
      }),
    );
    expect(await screen.findByRole('dialog', { name: /Your cart/ })).toBeInTheDocument();
    expect(getCart('elora')).toEqual([{ slug: 'rose-kurti', qty: 1 }]);
  });

  it('remembers the shopper’s dark mode for this store only', async () => {
    mockApi({ user: null, routes: withFacets() });
    const user = userEvent.setup();
    const { unmount } = renderRoute('/store/elora');
    const toggle = await screen.findByRole('button', { name: 'Dark mode' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle);
    expect(document.querySelector('.store')).toHaveAttribute('data-mode', 'dark');
    unmount();

    renderRoute('/store/elora');
    expect(await screen.findByRole('button', { name: 'Dark mode' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(window.localStorage.getItem('nexops:store-mode:v1:noksha')).toBeNull();
  });

  it('moves between the product tabs with the arrow keys', async () => {
    mockApi({ user: null, routes: withFacets() });
    const user = userEvent.setup();
    renderRoute('/store/elora/products/rose-kurti');

    const first = await screen.findByRole('tab', { name: 'Description' });
    expect(first).toHaveAttribute('aria-selected', 'true');
    first.focus();
    await user.keyboard('{ArrowRight}');
    const delivery = screen.getByRole('tab', { name: 'Delivery' });
    expect(delivery).toHaveFocus();
    expect(screen.getByRole('tabpanel', { name: 'Delivery' })).toHaveTextContent('Inside Dhaka');
    await user.keyboard('{Home}');
    expect(first).toHaveAttribute('aria-selected', 'true');
  });
});
