import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockApi } from '../../../test/mockApi.js';
import { renderRoute } from '../../../test/renderRoute.jsx';
import { accountSignalKey } from './AccountContext.js';
import { safeReturnPath, signInPath } from './returnPath.js';

const store = {
  slug: 'elora',
  name: 'Elora Atelier',
  tagline: null,
  heroTitle: 'Elora',
  heroBody: null,
  accentColor: '#7a2e3a',
  look: 'editorial',
  accentText: '#ffffff',
  logo: null,
  hero: null,
  contact: { email: null, phone: null, address: null },
  policies: { shipping: null, returns: null, privacy: null },
  delivery: { options: [], freeDeliveryMin: null },
  currency: 'BDT',
  aiChatEnabled: false,
  categories: [],
};

const NUSRAT = {
  id: '7',
  name: 'Nusrat Jahan',
  email: 'nusrat@example.test',
  phone: null,
  emailVerified: false,
  notifications: { orderUpdates: true, requestUpdates: true },
  createdAt: '2026-12-01T10:00:00.000Z',
};

/** A small stateful copy of the account API for one store. */
function accountApi({ signedIn = false, addresses = [] } = {}) {
  const state = { account: signedIn ? { ...NUSRAT } : null, addresses: [...addresses] };
  const base = '/storefronts/elora/account';
  const guard = (fn) => (req) => (state.account ? fn(req) : [401, 'CUSTOMER_UNAUTHENTICATED']);
  const routes = {
    'GET /storefronts/elora': () => [200, { store }],
    'GET /storefronts/elora/products': () => [200, { items: [], total: 0, page: 1, pageSize: 24 }],
    [`GET ${base}/session`]: () => [200, { account: state.account }],
    [`POST ${base}/login`]: ({ body }) => {
      if (body.password !== 'right password 1') return [401, 'INVALID_CREDENTIALS'];
      state.account = { ...NUSRAT, email: body.email };
      return [200, { account: state.account }];
    },
    [`POST ${base}/register`]: ({ body }) =>
      body.email === 'taken@example.test'
        ? [409, 'EMAIL_TAKEN']
        : [201, { account: (state.account = { ...NUSRAT, name: body.name, email: body.email }) }],
    [`POST ${base}/logout`]: () => {
      state.account = null;
      return [204];
    },
    [`POST ${base}/shopping/merge`]: () => [200, { cart: [], wishlist: [] }],
    [`GET ${base}/shopping`]: () => [200, { cart: [], wishlist: [] }],
    [`PUT ${base}/shopping`]: () => [200, { cart: [], wishlist: [] }],
    [`POST ${base}/password/reset`]: ({ body }) =>
      body.token === 'a'.repeat(43) ? [204] : [400, 'INVALID_TOKEN'],
    [`POST ${base}/delete`]: guard(({ body }) => {
      if (body.currentPassword !== 'right password 1') return [400, 'WRONG_PASSWORD'];
      state.account = null;
      return [204];
    }),
    [`GET ${base}/addresses`]: guard(() => [200, { addresses: state.addresses }]),
    [`POST ${base}/addresses`]: guard(({ body }) => {
      const address = { id: String(state.addresses.length + 1), isDefault: true, ...body };
      state.addresses = [address];
      return [201, { address }];
    }),
  };
  return { state, routes };
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

describe('return paths', () => {
  it('accepts only paths inside the same store', () => {
    expect(safeReturnPath('elora', '/store/elora/checkout?step=2')).toBe(
      '/store/elora/checkout?step=2',
    );
    for (const bad of [
      'https://evil.example/store/elora',
      '//evil.example/store/elora',
      '/\\evil.example',
      '/store/noksha/checkout',
      '/store/elora-fake/account',
      '/businesses/1/orders',
      'javascript:alert(1)',
      '/store/elora/account/sign-in?next=/x',
      '',
      null,
    ]) {
      expect(safeReturnPath('elora', bad), String(bad)).toBe('/store/elora/account');
    }
    expect(signInPath('elora', '/store/elora/account/addresses')).toBe(
      '/store/elora/account/sign-in?next=%2Fstore%2Felora%2Faccount%2Faddresses',
    );
  });
});

describe('store accounts', () => {
  it('sends a signed-out shopper to sign in, then back to the page they asked for', async () => {
    const api = accountApi();
    const { calls } = mockApi({ user: null, routes: api.routes });
    const user = userEvent.setup();
    const { router } = renderRoute('/store/elora/account/addresses');

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/store/elora/account/sign-in');
    // The app's own staff session check may refresh once at start; store requests never do.
    const refreshes = () => calls.filter((c) => c.path === '/auth/refresh').length;
    const before = refreshes();
    expect(router.state.location.search).toBe('?next=%2Fstore%2Felora%2Faccount%2Faddresses');
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/store/elora/account/sign-in',
    );

    await user.type(screen.getByLabelText('Email'), 'nusrat@example.test');
    await user.type(screen.getByLabelText('Password'), 'wrong password 1');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('INVALID_CREDENTIALS');

    await user.clear(screen.getByLabelText('Password'));
    await user.type(screen.getByLabelText('Password'), 'right password 1');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Addresses' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/store/elora/account/addresses');
    expect(screen.getByRole('link', { name: 'Your account, Nusrat Jahan' })).toBeInTheDocument();
    // A store sign-in never touches the staff session.
    expect(refreshes()).toBe(before);
  });

  it('notices a sign-out in another tab and protects the account pages again', async () => {
    const api = accountApi({ signedIn: true });
    mockApi({ user: null, routes: api.routes });
    const { router } = renderRoute('/store/elora/account');
    expect(await screen.findByRole('heading', { name: 'Hello, Nusrat Jahan' })).toBeInTheDocument();
    expect(screen.getByText('Confirm your email')).toBeInTheDocument();
    // Orders are not shown until order history exists (E03).
    expect(screen.queryByRole('heading', { name: /orders/i })).not.toBeInTheDocument();

    api.state.account = null;
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: accountSignalKey('elora'), newValue: '1' }),
      );
    });
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/store/elora/account/sign-in'),
    );
  });

  it('signs out when a request finds the session already ended', async () => {
    const api = accountApi({ signedIn: true });
    const { calls } = mockApi({ user: null, routes: api.routes });
    const user = userEvent.setup();
    const { router } = renderRoute('/store/elora/account');
    await screen.findByRole('heading', { name: 'Hello, Nusrat Jahan' });
    const refreshes = () => calls.filter((c) => c.path === '/auth/refresh').length;
    const before = refreshes();
    api.state.account = null; // e.g. the password was reset on another device
    await user.click(screen.getByRole('link', { name: 'Addresses' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/store/elora/account/sign-in'),
    );
    expect(refreshes()).toBe(before);
  });

  it('registers, shows server errors on the form and saves a first address', async () => {
    const api = accountApi();
    mockApi({ user: null, routes: api.routes });
    const user = userEvent.setup();
    renderRoute('/store/elora/account/register');
    await screen.findByRole('heading', { name: 'Create an account' });
    await user.type(screen.getByLabelText('Full name'), 'Nusrat Jahan');
    await user.type(screen.getByLabelText('Email'), 'taken@example.test');
    await user.type(screen.getByLabelText('Password'), 'a strong phrase 1');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('EMAIL_TAKEN');

    await user.clear(screen.getByLabelText('Email'));
    await user.type(screen.getByLabelText('Email'), 'nusrat@example.test');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('heading', { name: 'Hello, Nusrat Jahan' })).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Addresses' }));
    await user.click(await screen.findByRole('button', { name: 'Add address' }));
    await user.type(screen.getByLabelText('Recipient'), 'Nusrat Jahan');
    await user.type(screen.getByLabelText('Phone'), '01711000111');
    await user.type(screen.getByLabelText('Address'), 'House 12, Road 5');
    await user.type(screen.getByLabelText('City'), 'Dhaka');
    await user.click(screen.getByRole('button', { name: 'Save address' }));
    const card = await screen.findByTestId('address-card');
    expect(within(card).getByText('Default')).toBeInTheDocument();
    expect(card).toHaveTextContent('House 12, Road 5');
  });

  it('deletes the account only after the password and the typed word', async () => {
    const api = accountApi({ signedIn: true });
    const { calls } = mockApi({ user: null, routes: api.routes });
    const user = userEvent.setup();
    window.localStorage.setItem('nexops:wishlist:v1:elora', '["rose"]');
    const { router } = renderRoute('/store/elora/account/security');

    const section = (await screen.findByRole('heading', { name: 'Delete account' })).closest(
      'section',
    );
    expect(section).toHaveTextContent('Orders you placed still go ahead');
    await user.click(within(section).getByRole('button', { name: 'Delete account' }));
    const fill = (label, value) =>
      fireEvent.change(within(section).getByLabelText(label), { target: { value } });
    const submit = within(section).getByRole('button', { name: 'Delete my account' });
    fill('Current password', 'wrong password 1');
    fill('Type DELETE to confirm', 'delete');
    expect(submit).toBeDisabled();
    fill('Type DELETE to confirm', 'DELETE');
    await user.click(submit);
    expect(await within(section).findByRole('alert')).toHaveTextContent('WRONG_PASSWORD');

    fill('Current password', 'right password 1');
    await user.click(submit);
    await waitFor(() => expect(router.state.location.pathname).toBe('/store/elora'));
    expect(calls.filter((c) => c.path === '/storefronts/elora/account/delete')).toHaveLength(2);
    expect(window.localStorage.getItem('nexops:wishlist:v1:elora')).toBeNull();
    // Emptying the browser's lists must not be saved to the deleted account.
    expect(calls.filter((c) => c.method === 'PUT' && c.path.endsWith('/shopping'))).toEqual([]);
  });

  it('takes the reset token out of the address bar and handles a used link', async () => {
    const api = accountApi();
    mockApi({ user: null, routes: api.routes });
    const user = userEvent.setup();
    const replace = vi.spyOn(window.history, 'replaceState');
    renderRoute(`/store/elora/account/reset#token=${'b'.repeat(43)}`);
    await screen.findByRole('heading', { name: 'Choose a new password' });
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(String(replace.mock.calls.at(-1)[2])).not.toContain('token=');

    await user.type(screen.getByLabelText('New password'), 'a new phrase 22');
    await user.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('INVALID_TOKEN');
    expect(screen.getByRole('link', { name: 'Request a new link' })).toHaveAttribute(
      'href',
      '/store/elora/account/forgot-password',
    );
  });
});
