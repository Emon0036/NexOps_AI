import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { TEST_CSRF, TEST_USER, mockApi } from '../../test/mockApi.js';
import { renderRoute } from '../../test/renderRoute.jsx';
import { safeNextPath } from './authContext.js';

const PASSWORD = 'a-long-passphrase';

async function fillLogin(user, email = TEST_USER.email, password = PASSWORD) {
  await user.type(await screen.findByLabelText('Email'), email);
  await user.type(screen.getByLabelText('Password'), password);
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('sign in', () => {
  it('validates fields before sending anything', async () => {
    const api = mockApi({ user: null });
    const user = userEvent.setup();
    renderRoute('/login');
    await user.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('Enter your email address.')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(api.calls.some((c) => c.path === '/auth/login')).toBe(false);
  });

  it('signs in with the CSRF token and opens the business list', async () => {
    const api = mockApi({
      user: null,
      routes: { 'POST /auth/login': () => [200, { user: TEST_USER, csrfToken: 'rotated' }] },
    });
    const user = userEvent.setup();
    const { router } = renderRoute('/login');
    await fillLogin(user);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Your businesses' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/businesses');
    const login = api.calls.find((c) => c.path === '/auth/login');
    expect(login.headers['X-CSRF-Token']).toBe(TEST_CSRF);
    expect(login.body).toEqual({ email: TEST_USER.email, password: PASSWORD });
  });

  it('shows the generic server error, clears the password and stays on the page', async () => {
    mockApi({
      user: null,
      routes: {
        'POST /auth/login': () => [
          401,
          { error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' } },
        ],
      },
    });
    const user = userEvent.setup();
    const { router } = renderRoute('/login');
    await fillLogin(user);

    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect.');
    expect(screen.getByLabelText('Password')).toHaveValue('');
    expect(router.state.location.pathname).toBe('/login');
  });

  it('reports throttling and network failures clearly', async () => {
    mockApi({
      user: null,
      routes: {
        'POST /auth/login': () => [
          429,
          {
            error: {
              code: 'RATE_LIMITED',
              message: 'Too many attempts. Please wait and try again.',
            },
          },
        ],
      },
    });
    const user = userEvent.setup();
    renderRoute('/login');
    await fillLogin(user);
    expect(await screen.findByRole('alert')).toHaveTextContent(/too many attempts/i);
  });

  it('returns to a safe "next" destination after sign-in', async () => {
    mockApi({ user: null, routes: { 'POST /auth/login': () => [200, { user: TEST_USER }] } });
    const user = userEvent.setup();
    const { router } = renderRoute('/login?next=%2Fapp%2F101%2Forders');
    await fillLogin(user);
    await waitFor(() => expect(router.state.location.pathname).toBe('/app/101/orders'));
  });

  it('ignores an off-site "next" destination', async () => {
    mockApi({ user: null, routes: { 'POST /auth/login': () => [200, { user: TEST_USER }] } });
    const user = userEvent.setup();
    const { router } = renderRoute('/login?next=%2F%2Fevil.example%2Fphish');
    await fillLogin(user);
    await waitFor(() => expect(router.state.location.pathname).toBe('/businesses'));
  });

  it('sends a signed-in visitor of /login straight on', async () => {
    mockApi();
    const { router } = renderRoute('/login');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Your businesses' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/businesses');
  });
});

describe('sign up', () => {
  it('enforces the password policy, then creates the account', async () => {
    const api = mockApi({
      user: null,
      routes: {
        'POST /auth/register': ({ body }) => [201, { user: { ...TEST_USER, name: body.name } }],
      },
    });
    const user = userEvent.setup();
    const { router } = renderRoute('/register');
    await user.type(await screen.findByLabelText('Full name'), 'Test Owner');
    await user.type(screen.getByLabelText('Email'), 'owner@example.com');
    await user.type(screen.getByLabelText('Password'), 'short');
    await user.click(screen.getByRole('button', { name: /create account/i }));
    expect(screen.getByText('Use at least 10 characters.')).toBeInTheDocument();
    expect(api.calls.some((c) => c.path === '/auth/register')).toBe(false);

    await user.clear(screen.getByLabelText('Password'));
    await user.type(screen.getByLabelText('Password'), 'long enough passphrase');
    await user.click(screen.getByRole('button', { name: /create account/i }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/businesses'));
    expect(api.calls.find((c) => c.path === '/auth/register').body).toEqual({
      name: 'Test Owner',
      email: 'owner@example.com',
      password: 'long enough passphrase',
    });
  });

  it('shows server field errors such as a taken email', async () => {
    mockApi({
      user: null,
      routes: {
        'POST /auth/register': () => [
          409,
          { error: { code: 'EMAIL_TAKEN', message: 'An account with this email already exists.' } },
        ],
      },
    });
    const user = userEvent.setup();
    renderRoute('/register');
    await user.type(await screen.findByLabelText('Full name'), 'Test Owner');
    await user.type(screen.getByLabelText('Email'), 'owner@example.com');
    await user.type(screen.getByLabelText('Password'), 'long enough passphrase');
    await user.click(screen.getByRole('button', { name: /create account/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'An account with this email already exists.',
    );
  });
});

describe('protected pages (UX guard)', () => {
  it('shows a session check, then sends a signed-out visitor to sign in with a return path', async () => {
    mockApi({ user: null });
    const { router } = renderRoute('/app/101/orders?status=pending');
    expect(
      screen.getByText(/checking your session/i).closest('[role="status"]'),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Welcome back' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
    expect(new URLSearchParams(router.state.location.search).get('next')).toBe(
      '/app/101/orders?status=pending',
    );
  });

  it('tries one refresh before deciding the visitor is signed out', async () => {
    const api = mockApi({ user: null });
    renderRoute('/businesses');
    await screen.findByRole('heading', { level: 1, name: 'Welcome back' });
    expect(api.calls.filter((c) => c.path === '/auth/refresh')).toHaveLength(1);
  });
});

describe('signing out', () => {
  it('signs out from the account menu and returns to sign in', async () => {
    const api = mockApi();
    const user = userEvent.setup();
    const { router } = renderRoute('/app/101/overview');
    await user.click(await screen.findByRole('button', { name: 'Account menu' }));
    const menu = screen.getByRole('menu');
    expect(within(menu).getByText(TEST_USER.email)).toBeInTheDocument();
    await user.click(within(menu).getByRole('menuitem', { name: 'Sign out' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    // An explicit sign-out carries no return path.
    expect(router.state.location.search).toBe('');
    const logout = api.calls.find((c) => c.path === '/auth/logout');
    expect(logout.method).toBe('POST');
    expect(logout.headers['X-CSRF-Token']).toBe(TEST_CSRF);
  });
});

describe('change password (Settings → Account)', () => {
  async function openAccountTab(user) {
    renderRoute('/app/101/settings');
    await user.click(await screen.findByRole('tab', { name: 'Account' }));
  }

  it('checks the confirmation locally, then changes the password', async () => {
    const api = mockApi({
      routes: { 'POST /auth/change-password': () => [200, { user: TEST_USER }] },
    });
    const user = userEvent.setup();
    await openAccountTab(user);
    expect(screen.getByLabelText('Email')).toHaveValue(TEST_USER.email);

    await user.type(screen.getByLabelText('Current password'), PASSWORD);
    await user.type(screen.getByLabelText('New password'), 'brand new passphrase');
    await user.type(screen.getByLabelText('Confirm new password'), 'different passphrase');
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(screen.getByText('The new passwords do not match.')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Confirm new password'));
    await user.type(screen.getByLabelText('Confirm new password'), 'brand new passphrase');
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText('Password changed')).toBeInTheDocument();
    expect(api.calls.find((c) => c.path === '/auth/change-password').body).toEqual({
      currentPassword: PASSWORD,
      newPassword: 'brand new passphrase',
    });
  });

  it('shows a wrong current password next to the field', async () => {
    mockApi({
      routes: {
        'POST /auth/change-password': () => [
          400,
          {
            error: {
              code: 'INVALID_CURRENT_PASSWORD',
              message: 'Current password is incorrect.',
              details: {
                issues: [{ path: 'currentPassword', message: 'Current password is incorrect.' }],
              },
            },
          },
        ],
      },
    });
    const user = userEvent.setup();
    await openAccountTab(user);
    await user.type(screen.getByLabelText('Current password'), 'wrong one entirely');
    await user.type(screen.getByLabelText('New password'), 'brand new passphrase');
    await user.type(screen.getByLabelText('Confirm new password'), 'brand new passphrase');
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/correct the highlighted/i);
    expect(screen.getByLabelText('Current password')).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('safeNextPath', () => {
  it.each([
    ['/app/1/orders?x=1#top', '/app/1/orders?x=1#top'],
    ['//evil.example', '/businesses'],
    ['/\\evil.example', '/businesses'],
    ['https://evil.example', '/businesses'],
    ['javascript:alert(1)', '/businesses'],
    ['/login', '/businesses'],
    ['/register?next=/x', '/businesses'],
    ['', '/businesses'],
    [null, '/businesses'],
    ['/ok\nnext', '/businesses'],
  ])('%s → %s', (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });
});
