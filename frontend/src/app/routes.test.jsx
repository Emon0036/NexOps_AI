import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { mockApi } from '../test/mockApi.js';
import { renderRoute } from '../test/renderRoute.jsx';
import { NAV_GROUPS } from './navigation.js';
import { SECTION_ACCESS } from './permissions.js';

const SECTIONS = NAV_GROUPS.flatMap((group) => group.items);

// Signed in by default; tests about signed-out behaviour call mockApi({ user: null }).
beforeEach(() => {
  mockApi();
});

describe('routing', () => {
  it('redirects the root path to the business list', async () => {
    const { router } = renderRoute('/');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Your businesses' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/businesses');
  });

  it('renders the auth pages', async () => {
    mockApi({ user: null });
    renderRoute('/login');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Welcome back' }),
    ).toBeInTheDocument();
  });

  it('shows a not-found page for unknown routes', async () => {
    renderRoute('/no-such-page');
    expect(
      await screen.findByRole('heading', { level: 1, name: /page not found/i }),
    ).toBeInTheDocument();
  });

  it('shows a not-found state for an unknown business', async () => {
    renderRoute('/app/999/overview');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Business not found' }),
    ).toBeInTheDocument();
  });

  it('shows a not-found state for an unknown section inside a business', async () => {
    renderRoute('/app/101/does-not-exist');
    expect(
      await screen.findByRole('heading', { level: 1, name: /page not found/i }),
    ).toBeInTheDocument();
  });

  it('redirects a business root to its overview', async () => {
    const { router } = renderRoute('/app/101');
    await screen.findByRole('heading', { level: 1, name: /good (morning|afternoon|evening)/i });
    expect(router.state.location.pathname).toBe('/app/101/overview');
  });

  it.each(SECTIONS.map((item) => [item.section, item.label]))(
    'lets the owner open %s',
    async (section) => {
      renderRoute(`/app/101/${section}`);
      const heading = await screen.findByRole('heading', { level: 1 });
      expect(heading).not.toHaveTextContent(/don.t have access|not found/i);
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    },
  );
});

describe('role-based navigation (UX only)', () => {
  it('shows the viewer only the sections the viewer role may open', async () => {
    renderRoute('/app/103/overview');
    await screen.findByRole('heading', { level: 1 });
    const sidebar = screen.getByRole('complementary', { name: 'Sidebar' });
    const links = within(sidebar)
      .getAllByRole('link')
      .map((link) => link.textContent);
    const allowed = Object.entries(SECTION_ACCESS)
      .filter(([, roles]) => roles.includes('viewer'))
      .map(([section]) => SECTIONS.find((item) => item.section === section).label);
    for (const item of SECTIONS) {
      const shown = links.some((text) => text.startsWith(item.label));
      expect(shown, item.label).toBe(allowed.includes(item.label));
    }
  });

  it('blocks a viewer who navigates directly to the inbox', async () => {
    renderRoute('/app/103/inbox');
    expect(
      await screen.findByRole('heading', { level: 1, name: "You don't have access to this page" }),
    ).toBeInTheDocument();
  });

  it('blocks a viewer from the team page', async () => {
    renderRoute('/app/103/team');
    expect(
      await screen.findByRole('heading', { level: 1, name: "You don't have access to this page" }),
    ).toBeInTheDocument();
  });

  it('shows the real Messenger setup state instead of fictional sample data', async () => {
    renderRoute('/app/101/inbox');
    await screen.findByRole('heading', { level: 1, name: 'Unified Inbox' });
    expect(await screen.findByRole('heading', { name: 'Connect a Facebook Page' })).toBeVisible();
    expect(screen.queryByText(/sample data\./i)).not.toBeInTheDocument();
  });

  it('shows no sample-data banner on real pages', async () => {
    renderRoute('/app/101/overview');
    await screen.findByText('Active team members');
    expect(screen.queryByText(/isn’t connected to your business yet/i)).not.toBeInTheDocument();
  });
});

describe('business switcher', () => {
  it('opens with the keyboard and moves between businesses', async () => {
    const user = userEvent.setup();
    const { router } = renderRoute('/app/101/overview');
    await screen.findByRole('heading', { level: 1 });

    const trigger = screen.getAllByRole('button', { name: /dhaka threads/i })[0];
    trigger.focus();
    await user.keyboard('{ArrowDown}');
    const menu = await screen.findByRole('menu');
    await within(menu).findByRole('menuitem', { name: /gadget haat bd/i });
    const items = within(menu).getAllByRole('menuitem');
    expect(items[0]).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(items[1]).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(
      (await screen.findAllByRole('button', { name: /current business: gadget haat bd/i }))[0],
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/app/102/overview');
  });

  it('closes on Escape and returns focus to the trigger', async () => {
    const user = userEvent.setup();
    renderRoute('/app/101/overview');
    await screen.findByRole('heading', { level: 1 });
    const trigger = screen.getAllByRole('button', { name: /dhaka threads/i })[0];
    await user.click(trigger);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
