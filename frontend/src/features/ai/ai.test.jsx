import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi } from '../../test/mockApi.js';
import { renderRoute } from '../../test/renderRoute.jsx';

const SUGGEST = '/businesses/101/conversations/conversation-1/ai-suggestion';
const SEND = '/businesses/101/conversations/conversation-1/messages';
const inbox = {
  channels: [{ id: 'channel-1', pageId: '12345', pageName: 'Test Page', status: 'connected' }],
  conversations: [
    {
      id: 'conversation-1',
      status: 'open',
      contactName: 'Test Customer',
      unreadCount: 1,
      lastMessageAt: '2026-12-01T10:00:00.000Z',
      latestText: 'Panjabi ta koto taka?',
      latestDirection: 'inbound',
      pageName: 'Test Page',
    },
  ],
  messages: {
    'conversation-1': [
      {
        id: 'message-1',
        direction: 'inbound',
        text: 'Panjabi ta koto taka?',
        senderName: 'Test Customer',
        sentAt: '2026-12-01T10:00:00.000Z',
        deliveryStatus: 'received',
      },
    ],
  },
};
const calls = (api, method, path) =>
  api.calls.filter((call) => call.method === method && call.path === path);

async function openConversation() {
  renderRoute('/app/101/inbox?c=conversation-1');
  return screen.findByRole('list', { name: 'Messages' });
}

describe('Inbox AI suggestions', () => {
  it(
    'drafts, lets a person edit and send through the normal Send API, and never auto-sends',
    { timeout: 20_000 },
    async () => {
      const user = userEvent.setup();
      const api = mockApi({
        messenger: inbox,
        ai: {
          available: true,
          enabled: true,
          suggestion: {
            reply: 'Cotton Panjabi er dam 1250 taka.',
            needsHuman: false,
            reason: 'Price from the product list.',
            sources: [{ type: 'product', id: '7', label: 'Cotton Panjabi' }],
            generatedAt: '2026-12-01T10:00:00.000Z',
          },
        },
      });
      await openConversation();
      await user.click(await screen.findByRole('button', { name: 'Suggest a reply' }));
      const panel = screen.getByRole('region', { name: 'AI reply suggestion' });
      expect(
        await within(panel).findByText('Cotton Panjabi er dam 1250 taka.'),
      ).toBeInTheDocument();
      expect(within(panel).getByText('AI draft: check before sending')).toBeInTheDocument();
      expect(within(panel).getByText('Based on: Cotton Panjabi')).toBeInTheDocument();
      expect(calls(api, 'POST', SUGGEST)).toHaveLength(1);
      expect(calls(api, 'POST', SEND)).toHaveLength(0);

      await user.click(within(panel).getByRole('button', { name: 'Regenerate' }));
      await waitFor(() => expect(calls(api, 'POST', SUGGEST)).toHaveLength(2));
      expect(calls(api, 'POST', SEND)).toHaveLength(0);

      await user.click(await within(panel).findByRole('button', { name: 'Use in reply' }));
      const box = screen.getByRole('textbox', { name: 'Reply to Test Customer' });
      expect(box).toHaveValue('Cotton Panjabi er dam 1250 taka.');
      expect(box).toHaveFocus();
      expect(calls(api, 'POST', SEND)).toHaveLength(0);

      await user.type(box, ' Size ki lagbe?');
      await user.click(screen.getByRole('button', { name: 'Send' }));
      await waitFor(() => expect(calls(api, 'POST', SEND)).toHaveLength(1));
      expect(calls(api, 'POST', SEND)[0].body.text).toBe(
        'Cotton Panjabi er dam 1250 taka. Size ki lagbe?',
      );
    },
  );

  it('shows a needs-a-person warning and renders HTML-looking text as plain text', async () => {
    const user = userEvent.setup();
    mockApi({
      messenger: inbox,
      ai: {
        available: true,
        enabled: true,
        suggestion: {
          reply: '<img src=x onerror=alert(1)> Please wait for our team.',
          needsHuman: true,
          reason: 'Stock is not in the business data.',
          sources: [],
          generatedAt: '2026-12-01T10:00:00.000Z',
        },
      },
    });
    const { container } = { container: document.body };
    await openConversation();
    await user.click(await screen.findByRole('button', { name: 'Suggest a reply' }));
    expect(
      await screen.findByText('Needs a person to check: Stock is not in the business data.'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('ai-suggestion-text')).toHaveTextContent(
      '<img src=x onerror=alert(1)> Please wait for our team.',
    );
    expect(container.querySelector('[data-testid="ai-suggestion-text"] img')).toBeNull();
  });

  it('falls back to the human when the provider is rate limited', async () => {
    const user = userEvent.setup();
    const api = mockApi({
      messenger: inbox,
      ai: { available: true, enabled: true },
      routes: {
        [`POST ${SUGGEST}`]: () => [429, 'AI_RATE_LIMITED'],
      },
    });
    await openConversation();
    await user.click(await screen.findByRole('button', { name: 'Suggest a reply' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('AI_RATE_LIMITED');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    expect(screen.getByRole('textbox', { name: 'Reply to Test Customer' })).toBeEnabled();
    expect(calls(api, 'POST', SEND)).toHaveLength(0);
  });

  it('explains when suggestions are off or not configured, without a suggest button', async () => {
    mockApi({ messenger: inbox, ai: { available: true, enabled: false } });
    await openConversation();
    expect(
      await screen.findByText(
        'AI reply suggestions are off. The owner can turn them on in AI Assistant.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Suggest a reply' })).not.toBeInTheDocument();
  });
});

describe('AI auto-pilot', () => {
  it('lets the owner turn it on only with suggestions on, and explains the guardrails', async () => {
    const user = userEvent.setup();
    const api = mockApi({ ai: { available: true, disclosureAccepted: true } });
    renderRoute('/app/101/ai');
    const autopilot = await screen.findByRole('switch', { name: 'AI auto-pilot' });
    expect(autopilot).toBeDisabled();
    expect(screen.getByText('Turn on reply suggestions first.')).toBeInTheDocument();

    await user.click(screen.getByRole('switch', { name: 'Suggest replies' }));
    expect(autopilot).toBeEnabled();
    await user.click(autopilot);
    expect(screen.getByRole('note')).toHaveTextContent('At most one reply per customer message');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(calls(api, 'PATCH', '/businesses/101/ai/settings')).toHaveLength(1));
    expect(calls(api, 'PATCH', '/businesses/101/ai/settings')[0].body).toMatchObject({
      enabled: true,
      autopilot: true,
    });

    // Turning suggestions off turns the auto-pilot off with it.
    await user.click(await screen.findByRole('switch', { name: 'Suggest replies' }));
    expect(screen.getByRole('switch', { name: 'AI auto-pilot' })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: 'AI auto-pilot' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(calls(api, 'PATCH', '/businesses/101/ai/settings')).toHaveLength(2));
    expect(calls(api, 'PATCH', '/businesses/101/ai/settings')[1].body).toMatchObject({
      enabled: false,
      autopilot: false,
    });
  });

  it('shows in the inbox when it is on, labels AI replies and flags hand-overs', async () => {
    mockApi({
      messenger: {
        ...inbox,
        conversations: [{ ...inbox.conversations[0], autopilotHandoff: 'not_confident' }],
        messages: {
          'conversation-1': [
            ...inbox.messages['conversation-1'],
            {
              id: 'message-2',
              direction: 'outbound',
              text: 'Cotton Panjabi er dam 1250 taka.',
              senderName: 'AI auto-pilot',
              sentBy: 'ai',
              sentAt: '2026-12-01T10:00:05.000Z',
              deliveryStatus: 'accepted',
            },
          ],
        },
      },
      ai: { available: true, enabled: true, autopilot: true },
    });
    const messages = await openConversation();
    expect(await screen.findByText('AI auto-pilot on')).toBeInTheDocument();
    expect(within(messages).getByText('Sent by AI auto-pilot')).toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: 'Conversations' })).getByText('Needs reply'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/AI auto-pilot is on: confident answers are sent automatically\./),
    ).toBeInTheDocument();
  });
});

describe('AI Assistant page', () => {
  it('requires the data-sharing notice before the owner can turn suggestions on', async () => {
    const user = userEvent.setup();
    const api = mockApi({ ai: { available: true } });
    renderRoute('/app/101/ai');
    await user.click(await screen.findByRole('switch', { name: 'Suggest replies' }));
    expect(screen.getByText('Data sharing with the AI provider')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Accept the data-sharing notice to turn on suggestions.',
    );
    expect(calls(api, 'PATCH', '/businesses/101/ai/settings')).toHaveLength(0);

    await user.click(screen.getByRole('checkbox', { name: /I understand and accept/ }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Reply language' }), 'bn');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(calls(api, 'PATCH', '/businesses/101/ai/settings')).toHaveLength(1));
    expect(calls(api, 'PATCH', '/businesses/101/ai/settings')[0].body).toEqual({
      enabled: true,
      autopilot: false,
      tone: 'friendly',
      replyLanguage: 'bn',
      acceptDisclosure: true,
    });
    expect(await screen.findByRole('switch', { name: 'Suggest replies' })).toBeChecked();
  });

  it('lets the owner add, edit, deactivate and delete knowledge entries', async () => {
    const user = userEvent.setup();
    const api = mockApi({ ai: { available: true } });
    renderRoute('/app/101/ai');
    await user.click(await screen.findByRole('tab', { name: 'Knowledge' }));
    expect(await screen.findByText('No knowledge yet')).toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox', { name: 'Type' }), 'policy');
    await user.type(screen.getByRole('textbox', { name: 'Title' }), 'Delivery');
    await user.type(
      screen.getByRole('textbox', { name: 'Answer' }),
      'Dhaka te 2 din, charge 60 taka.',
    );
    await user.click(screen.getByRole('button', { name: 'Add entry' }));
    const list = () => screen.getByRole('list', { name: 'Knowledge entries' });
    expect(await screen.findByText('Dhaka te 2 din, charge 60 taka.')).toBeInTheDocument();
    expect(calls(api, 'POST', '/businesses/101/ai/knowledge')[0].body).toEqual({
      kind: 'policy',
      title: 'Delivery',
      body: 'Dhaka te 2 din, charge 60 taka.',
    });

    await user.click(within(list()).getByRole('button', { name: 'Edit Delivery' }));
    const title = screen.getByRole('textbox', { name: 'Title' });
    await user.clear(title);
    await user.type(title, 'Delivery charges');
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    expect(await screen.findByText('Delivery charges')).toBeInTheDocument();

    await user.click(within(list()).getByRole('button', { name: 'Deactivate Delivery charges' }));
    expect(await screen.findByText('Inactive')).toBeInTheDocument();

    await user.click(within(list()).getByRole('button', { name: 'Delete Delivery charges' }));
    await user.click(
      within(list()).getByRole('button', { name: 'Confirm delete Delivery charges' }),
    );
    expect(await screen.findByText('No knowledge yet')).toBeInTheDocument();
  });

  it('previews a draft from a synthetic message', async () => {
    const user = userEvent.setup();
    const api = mockApi({ ai: { available: true, disclosureAccepted: true } });
    renderRoute('/app/101/ai');
    await user.click(await screen.findByRole('tab', { name: 'Test reply' }));
    await user.type(
      screen.getByRole('textbox', { name: 'Customer message' }),
      'Delivery koto din?',
    );
    await user.click(screen.getByRole('button', { name: 'Draft a test reply' }));
    expect(await screen.findByTestId('ai-suggestion-text')).toBeInTheDocument();
    expect(calls(api, 'POST', '/businesses/101/ai/test')[0].body).toEqual({
      message: 'Delivery koto din?',
    });
  });

  it('shows managers a read-only view without knowledge or test tabs', async () => {
    mockApi({ ai: { available: false } });
    renderRoute('/app/102/ai');
    expect(await screen.findByText('Provider not configured')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Knowledge' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Test reply' })).not.toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Suggest replies' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Save changes/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });
});
