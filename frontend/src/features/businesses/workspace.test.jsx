import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi } from '../../test/mockApi.js';
import { renderRoute } from '../../test/renderRoute.jsx';

describe('workspace loading', () => {
  it('shows "Business not found" when the API denies the business (not a member)', async () => {
    mockApi();
    renderRoute('/app/999/overview');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Business not found' }),
    ).toBeInTheDocument();
  });

  it('takes the role from the API, not from anything in the URL or the browser', async () => {
    mockApi({ businesses: [{ id: '101', name: 'Dhaka Threads', role: 'viewer' }] });
    renderRoute('/app/101/settings');
    expect(
      await screen.findByRole('heading', { level: 1, name: "You don't have access to this page" }),
    ).toBeInTheDocument();
  });

  it('never shows a previous business’s late answer after switching', async () => {
    let release;
    let firstSignal;
    mockApi({
      routes: {
        'GET /businesses/101/overview': ({ signal }) => {
          firstSignal = signal;
          return new Promise((resolve) => {
            release = () =>
              resolve([
                200,
                {
                  business: { id: '101', name: 'Dhaka Threads', role: 'owner' },
                  counts: { activeMembers: 777, pendingInvitations: 0 },
                  unavailable: [],
                },
              ]);
          });
        },
      },
    });
    const { router } = renderRoute('/app/101/overview');
    await waitFor(() => expect(release).toBeTypeOf('function'));

    await act(() => router.navigate('/app/102/overview'));
    await screen.findByRole('button', { name: /current business: gadget haat bd/i });
    expect(await screen.findByText('Active team members')).toBeInTheDocument();
    expect(firstSignal.aborted).toBe(true);

    await act(async () => release());
    expect(screen.queryByText('777')).not.toBeInTheDocument();
  });
});

describe('team management', () => {
  it('lets the owner invite, change roles and revoke invitations', async () => {
    const user = userEvent.setup();
    const api = mockApi();
    api.teams.get('101').members.push({
      userId: '7',
      name: 'Nadia Akter',
      email: 'nadia@example.com',
      role: 'agent',
      joinedAt: '2026-12-01T10:00:00.000Z',
    });
    renderRoute('/app/101/team');
    await screen.findByText('Nadia Akter');

    // The owner's own row is locked.
    expect(
      screen.queryByRole('combobox', { name: /role of rafiq islam/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Owner can’t be removed')).toBeInTheDocument();

    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Role of Nadia Akter' }),
      'viewer',
    );
    await waitFor(() =>
      expect(api.calls).toContainEqual(
        expect.objectContaining({
          method: 'PATCH',
          path: '/businesses/101/members/7',
          body: { role: 'viewer' },
        }),
      ),
    );

    await user.click(screen.getByRole('button', { name: /invite member/i }));
    const dialog = await screen.findByRole('dialog', { name: 'Invite a team member' });
    expect(within(dialog).getByText(/email delivery isn't set up yet/i)).toBeInTheDocument();
    const roles = within(dialog)
      .getAllByRole('option')
      .map((option) => option.value);
    expect(roles).toEqual(['manager', 'agent', 'viewer']);
    await user.type(within(dialog).getByLabelText('Email'), 'new@example.com');
    await user.click(within(dialog).getByRole('button', { name: /send invitation/i }));
    const invitations = await screen.findByRole('heading', { name: 'Pending invitations' });
    expect(invitations).toBeInTheDocument();
    expect(api.calls).toContainEqual(
      expect.objectContaining({
        method: 'POST',
        path: '/businesses/101/members',
        body: { email: 'new@example.com', role: 'agent' },
      }),
    );

    await user.click(
      screen.getByRole('button', { name: 'Revoke the invitation for new@example.com' }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Pending invitations' }),
      ).not.toBeInTheDocument(),
    );
  });

  it('removes a member after confirmation', async () => {
    const user = userEvent.setup();
    const api = mockApi();
    api.teams.get('101').members.push({
      userId: '8',
      name: 'Karim Uddin',
      email: 'karim@example.com',
      role: 'viewer',
      joinedAt: '2026-12-01T10:00:00.000Z',
    });
    renderRoute('/app/101/team');
    await user.click(await screen.findByRole('button', { name: 'Remove Karim Uddin' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove team member' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.queryByText('Karim Uddin')).not.toBeInTheDocument());
    expect(api.calls).toContainEqual(
      expect.objectContaining({ method: 'DELETE', path: '/businesses/101/members/8' }),
    );
  });

  it('shows the manager a read-only team', async () => {
    mockApi();
    renderRoute('/app/102/team');
    await screen.findByRole('row', { name: /Rafiq Islam/ });
    expect(screen.queryByRole('button', { name: /invite member/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^remove/i })).not.toBeInTheDocument();
  });
});

describe('business settings', () => {
  it('saves only changed fields and updates the shell', async () => {
    const user = userEvent.setup();
    const api = mockApi();
    renderRoute('/app/101/settings');
    const name = await screen.findByLabelText('Business name');
    const save = screen.getByRole('button', { name: /save changes/i });
    expect(save).toBeDisabled();

    await user.clear(name);
    await user.type(name, 'Dhaka Threads Ltd');
    await user.type(screen.getByLabelText(/contact phone/i), '01711000000');
    await user.click(save);

    await screen.findByRole('button', { name: /current business: dhaka threads ltd/i });
    const patch = api.calls.find((c) => c.method === 'PATCH');
    expect(patch).toMatchObject({
      path: '/businesses/101',
      body: { name: 'Dhaka Threads Ltd', phone: '01711000000' },
    });
  });
});

describe('invitations for the signed-in user', () => {
  it('accepts an invitation and opens the business', async () => {
    const user = userEvent.setup();
    mockApi({
      invitations: [
        {
          id: '42',
          businessName: 'Cha Corner',
          invitedBy: 'Sumi Das',
          role: 'agent',
          expiresAt: '2026-12-20T00:00:00.000Z',
          createdAt: '2026-12-10T00:00:00.000Z',
        },
      ],
    });
    const { router } = renderRoute('/businesses');
    expect((await screen.findByText(/sumi das/i)).closest('p')).toHaveTextContent(
      'Sumi Das invited you to Cha Corner as Agent.',
    );
    await user.click(screen.getByRole('button', { name: 'Accept the invitation to Cha Corner' }));
    await screen.findByRole('button', { name: /current business: cha corner/i });
    expect(router.state.location.pathname).toMatch(/^\/app\/\d+\/overview$/);
  });

  it('declines an invitation', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      invitations: [
        {
          id: '43',
          businessName: 'Cha Corner',
          invitedBy: 'Sumi Das',
          role: 'viewer',
          expiresAt: '2026-12-20T00:00:00.000Z',
          createdAt: '2026-12-10T00:00:00.000Z',
        },
      ],
    });
    renderRoute('/businesses');
    await user.click(
      await screen.findByRole('button', { name: 'Decline the invitation to Cha Corner' }),
    );
    await waitFor(() => expect(screen.queryByText(/sumi das/i)).not.toBeInTheDocument());
    expect(api.calls).toContainEqual(
      expect.objectContaining({ method: 'POST', path: '/invitations/43/decline' }),
    );
  });
});
