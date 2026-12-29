import { vi } from 'vitest';

export const TEST_USER = Object.freeze({
  id: '1',
  name: 'Rafiq Islam',
  email: 'rafiq@example.com',
});
export const TEST_CSRF = 'csrf-test-token';

const STAMP = '2026-12-01T10:00:00.000Z';

/** The signed-in test user's memberships: a different role in each business. */
export const TEST_BUSINESSES = Object.freeze([
  { id: '101', name: 'Dhaka Threads', category: 'Fashion & Clothing', role: 'owner' },
  { id: '102', name: 'Gadget Haat BD', category: 'Electronics & Gadgets', role: 'manager' },
  { id: '103', name: 'Bazar Basket', category: 'Food & Grocery', role: 'viewer' },
]);

function business(entry) {
  return {
    currency: 'BDT',
    description: null,
    contactEmail: null,
    phone: null,
    createdAt: STAMP,
    updatedAt: STAMP,
    ...entry,
  };
}

function respond(status, body) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function apiError(status, code, message = code) {
  return respond(status, { error: { code, message, requestId: 'req-test' } });
}

/**
 * Replaces fetch with a small in-memory version of the API, so component tests can control the
 * session and workspace. The real server behaviour (including every permission check) is covered
 * by the backend and Playwright suites; this mock only mirrors response shapes.
 *
 * @param {{
 *   user?: { id: string, name: string, email: string } | null,
 *   businesses?: Array<{ id: string, name: string, category?: string, role: string }>,
 *   invitations?: Array<object>,
 *   messenger?: { setupAvailable?: boolean, oauthAvailable?: boolean, channels?: Array<object>, conversations?: Array<object>, messages?: Record<string, Array<object>> },
 *   alerts?: Array<object>,
 *   ai?: { available?: boolean, enabled?: boolean, autopilot?: boolean, answer?: object, disclosureAccepted?: boolean, knowledge?: Array<object>, suggestion?: object },
 *   routes?: Record<string, (req: { body: any, headers: Record<string, string>, signal?: AbortSignal, searchParams: URLSearchParams }) => [number, any?] | Promise<[number, any?]>>,
 * }} [options]  `routes` override "METHOD /path" (relative to /api/v1).
 */
export function mockApi({
  user = TEST_USER,
  businesses = TEST_BUSINESSES,
  invitations = [],
  messenger = {},
  ai: aiOptions = {},
  alerts = [],
  routes = {},
} = {}) {
  let current = user;
  const workspace = new Map(businesses.map((b) => [b.id, business(b)]));
  const teams = new Map(
    businesses.map((b) => [
      b.id,
      {
        members: [
          {
            userId: TEST_USER.id,
            name: TEST_USER.name,
            email: TEST_USER.email,
            role: b.role,
            joinedAt: STAMP,
          },
        ],
        invitations: [],
      },
    ]),
  );
  let myInvitations = [...invitations];
  const inbox = {
    setupAvailable: messenger.setupAvailable ?? false,
    oauthAvailable: messenger.oauthAvailable ?? false,
    channels: (messenger.channels ?? []).map((channel) => ({ ...channel })),
    conversations: (messenger.conversations ?? []).map((conversation) => ({ ...conversation })),
    messages: Object.fromEntries(
      Object.entries(messenger.messages ?? {}).map(([id, messages]) => [
        id,
        messages.map((message) => ({ ...message })),
      ]),
    ),
  };
  const ai = {
    available: aiOptions.available ?? false,
    settings: {
      enabled: aiOptions.enabled ?? false,
      autopilot: aiOptions.autopilot ?? false,
      tone: 'friendly',
      replyLanguage: 'match',
      disclosureAccepted: aiOptions.disclosureAccepted ?? aiOptions.enabled ?? false,
    },
    knowledge: (aiOptions.knowledge ?? []).map((entry) => ({ ...entry })),
    suggestion: aiOptions.suggestion ?? {
      reply: 'Thanks for your message! A team member will confirm the details.',
      needsHuman: false,
      reason: 'Drafted from the delivery policy.',
      sources: [],
      generatedAt: STAMP,
    },
  };
  let nextId = 500;
  const calls = [];

  function handle(method, path, body, searchParams) {
    let match;
    if ((match = path.match(/^\/businesses\/([^/]+)\/ai\/settings$/))) {
      const provider = ai.available
        ? { available: true, name: 'Groq', model: 'test-model' }
        : { available: false, name: null, model: null };
      if (method === 'GET') return [200, { settings: { ...ai.settings }, provider }];
      if (method === 'PATCH') {
        const { acceptDisclosure, ...changes } = body;
        if (changes.enabled && !ai.settings.disclosureAccepted && !acceptDisclosure) {
          return [409, 'AI_DISCLOSURE_REQUIRED'];
        }
        if (changes.autopilot && !(changes.enabled ?? ai.settings.enabled)) {
          return [409, 'AI_AUTOPILOT_REQUIRES_SUGGESTIONS'];
        }
        if (changes.enabled === false) changes.autopilot = false;
        ai.settings = {
          ...ai.settings,
          ...changes,
          disclosureAccepted: ai.settings.disclosureAccepted || Boolean(acceptDisclosure),
        };
        return [200, { settings: { ...ai.settings }, provider }];
      }
    }
    if ((match = path.match(/^\/businesses\/([^/]+)\/ai\/usage$/))) {
      if (method === 'GET')
        return [
          200,
          {
            usage: { used: 0, limit: 200, byOutcome: {}, autopilotSent: 0, autopilotLimit: 100 },
          },
        ];
    }
    if ((match = path.match(/^\/businesses\/([^/]+)\/ai\/knowledge$/))) {
      if (method === 'GET') return [200, { entries: ai.knowledge, limit: 100 }];
      if (method === 'POST') {
        const entry = { id: String(nextId++), active: true, updatedAt: STAMP, ...body };
        ai.knowledge.push(entry);
        return [201, { entry }];
      }
    }
    if ((match = path.match(/^\/businesses\/([^/]+)\/ai\/knowledge\/([^/]+)$/))) {
      const entry = ai.knowledge.find((row) => row.id === match[2]);
      if (!entry) return [404, 'NOT_FOUND'];
      if (method === 'PATCH') {
        Object.assign(entry, body);
        return [200, { entry }];
      }
      if (method === 'DELETE') {
        ai.knowledge = ai.knowledge.filter((row) => row.id !== match[2]);
        return [204];
      }
    }
    if (path.endsWith('/external-stores')) return [200, { configured: false, connections: [] }];
    if (path.endsWith('/ai/copilot'))
      return [
        200,
        {
          topic: method === 'GET' ? 'summary' : 'sales',
          asOf: STAMP,
          from: '2026-12-13',
          to: '2026-12-13',
          currency: 'BDT',
          metrics: { orders: 1, orderValue: '95.25', collected: '0.00', pending: 1 },
          ...(method === 'POST'
            ? { ai: 'off' }
            : {
                alerts: [
                  {
                    key: 'pending',
                    count: 3,
                    filter: { scope: 'eligible', status: 'pending' },
                  },
                ],
              }),
        },
      ];
    if (
      (match = path.match(/^\/businesses\/([^/]+)\/conversations\/([^/]+)\/ai-suggestion$/)) ||
      (match = path.match(/^\/businesses\/([^/]+)\/ai\/test$/)) ||
      (match = path.match(/^\/businesses\/([^/]+)\/ai\/assistant$/))
    ) {
      if (method === 'POST') {
        if (!ai.available) return [503, 'AI_NOT_CONFIGURED'];
        if (path.endsWith('/ai-suggestion') && !ai.settings.enabled) return [409, 'AI_DISABLED'];
        if (path.endsWith('/assistant')) {
          return [200, { answer: { ...(aiOptions.answer ?? ai.suggestion) } }];
        }
        return [200, { suggestion: { ...ai.suggestion } }];
      }
    }
    if ((match = path.match(/^\/businesses\/([^/]+)\/channels$/))) {
      if (method === 'GET')
        return [
          200,
          {
            setupAvailable: inbox.setupAvailable,
            oauthAvailable: inbox.oauthAvailable,
            channels: inbox.channels,
          },
        ];
    }
    if ((match = path.match(/^\/businesses\/([^/]+)\/channels\/([^/]+)\/sync$/))) {
      if (method === 'POST')
        return [200, { conversations: 0, messages: 0, newMessages: 0, autopilotTriggered: 0 }];
    }
    if ((match = path.match(/^\/businesses\/([^/]+)\/channels\/([^/]+)\/scan-mode$/))) {
      if (method === 'PATCH') {
        const channel = inbox.channels.find((item) => item.id === match[2]);
        if (!channel) return [404, 'NOT_FOUND'];
        channel.scanMode = body.scanMode;
        return [200, { channel: { id: channel.id, scanMode: channel.scanMode } }];
      }
    }
    if ((match = path.match(/^\/businesses\/([^/]+)\/channels\/([^/]+)$/))) {
      if (method === 'DELETE') {
        inbox.channels = inbox.channels.filter((channel) => channel.id !== match[2]);
        return [204];
      }
    }
    if ((match = path.match(/^\/businesses\/([^/]+)\/conversations$/))) {
      if (method === 'GET') {
        let rows = inbox.conversations;
        const status = searchParams.get('status') ?? 'all';
        const search = (searchParams.get('search') ?? '').toLowerCase();
        if (status === 'unread') rows = rows.filter((row) => row.unreadCount > 0);
        else if (status !== 'all') rows = rows.filter((row) => row.status === status);
        if (search) {
          rows = rows.filter(
            (row) =>
              row.contactName.toLowerCase().includes(search) ||
              row.latestText.toLowerCase().includes(search),
          );
        }
        return [200, { conversations: rows }];
      }
    }
    if (
      (match = path.match(
        /^\/businesses\/([^/]+)\/conversations\/([^/]+)\/unknown-delivery\/acknowledge$/,
      ))
    ) {
      if (method === 'POST') {
        const conversation = inbox.conversations.find((row) => row.id === match[2]);
        if (!conversation) return [404, 'NOT_FOUND'];
        let acknowledged = 0;
        for (const message of inbox.messages[match[2]] ?? []) {
          if (
            message.direction === 'outbound' &&
            message.deliveryStatus === 'unknown' &&
            !message.unknownReviewedAt
          ) {
            message.unknownReviewedAt = new Date().toISOString();
            acknowledged += 1;
          }
        }
        conversation.hasUnknownDelivery = false;
        conversation.unknownDeliveryText = null;
        conversation.unknownDeliveryAt = null;
        return [200, { acknowledged, hasUnknownDelivery: false }];
      }
    }
    if ((match = path.match(/^\/businesses\/([^/]+)\/conversations\/([^/]+)\/messages$/))) {
      const conversation = inbox.conversations.find((row) => row.id === match[2]);
      if (!conversation) return [404, 'NOT_FOUND'];
      if (method === 'GET') {
        conversation.unreadCount = 0;
        return [200, { messages: inbox.messages[match[2]] ?? [] }];
      }
      if (method === 'POST') {
        const sentAt = new Date().toISOString();
        const message = {
          id: String(nextId++),
          direction: 'outbound',
          text: body.text,
          senderName: TEST_USER.name,
          sentAt,
          deliveryStatus: 'accepted',
        };
        inbox.messages[match[2]] ??= [];
        inbox.messages[match[2]].push(message);
        conversation.latestText = body.text;
        conversation.latestDirection = 'outbound';
        conversation.lastMessageAt = sentAt;
        return [201, { message, deliveryNote: 'Meta accepted the API request.' }];
      }
    }
    if ((match = path.match(/^\/businesses\/([^/]+)\/conversations\/([^/]+)\/status$/))) {
      if (method === 'PATCH') {
        const conversation = inbox.conversations.find((row) => row.id === match[2]);
        if (!conversation) return [404, 'NOT_FOUND'];
        conversation.status = body.status;
        return [200, { conversation: { id: conversation.id, status: conversation.status } }];
      }
    }
    if (method === 'GET' && path === '/businesses') {
      return [200, { businesses: [...workspace.values()] }];
    }
    if (method === 'POST' && path === '/businesses') {
      const created = business({ id: String(nextId++), role: 'owner', ...body });
      workspace.set(created.id, created);
      teams.set(created.id, { members: [], invitations: [] });
      return [201, { business: created }];
    }
    if ((match = path.match(/^\/businesses\/([^/]+)(\/.*)?$/))) {
      const [, id, rest = ''] = match;
      const found = workspace.get(id);
      if (!found) return [404, 'NOT_FOUND'];
      const team = teams.get(id);
      if (method === 'GET' && rest === '') return [200, { business: found }];
      if (method === 'PATCH' && rest === '') {
        const updated = { ...found, ...body, updatedAt: new Date(Date.now()).toISOString() };
        workspace.set(id, updated);
        return [200, { business: updated }];
      }
      if (method === 'GET' && rest === '/overview') {
        const counts = { activeMembers: team.members.length };
        if (found.role === 'owner') {
          counts.pendingInvitations = team.invitations.length;
          counts.revenue = '0.00';
        }
        counts.products = 0;
        counts.customers = 0;
        counts.orders = 0;
        return [
          200,
          {
            business: { id, name: found.name, role: found.role },
            counts,
            unavailable: ['inbox'],
          },
        ];
      }
      if (method === 'GET' && rest === '/inventory/alerts') {
        if (!['owner', 'manager'].includes(found.role)) return [403, 'FORBIDDEN'];
        return [
          200,
          {
            alerts,
            counts: {
              outOfStock: alerts.filter((a) => a.level === 'out_of_stock').length,
              lowStock: alerts.filter((a) => a.level === 'low_stock').length,
            },
            limit: 100,
          },
        ];
      }
      if (
        method === 'GET' &&
        ['/products', '/inventory', '/customers', '/orders', '/expenses'].includes(rest)
      ) {
        return [200, { items: [], total: 0, page: 1, pageSize: 20 }];
      }
      if (method === 'GET' && rest === '/order-filters') {
        return [200, { pages: [], categories: [], stores: [], openRequests: 0 }];
      }
      if (method === 'GET' && rest === '/analytics') {
        return [
          200,
          // The E07 response for a period without orders (see operations.service getAnalytics).
          {
            range: { from: '2026-01-01', to: '2026-01-30', timezone: 'Asia/Dhaka' },
            currency: 'BDT',
            revenue: '0.00',
            orders: 0,
            expenses: '0.00',
            customers: 0,
            totals: {
              placed: 0,
              eligible: 0,
              orderValue: '0.00',
              paidRevenue: '0.00',
              paidOrders: 0,
              awaitingPayment: { orders: 0, value: '0.00' },
              refunded: { orders: 0, value: '0.00' },
              cancelled: 0,
              returned: 0,
            },
            finance: null,
            bySource: [],
            buyers: { buyers: 0, repeatBuyers: 0, newCustomers: 0 },
            topProducts: [],
            definitions: {},
          },
        ];
      }
      if (method === 'GET' && rest === '/members') {
        if (!['owner', 'manager'].includes(found.role)) return [403, 'FORBIDDEN'];
        return [
          200,
          { members: team.members, invitations: found.role === 'owner' ? team.invitations : [] },
        ];
      }
      if (method === 'POST' && rest === '/members') {
        const invitation = {
          id: String(nextId++),
          email: body.email.toLowerCase(),
          role: body.role,
          status: 'pending',
          expiresAt: STAMP,
          createdAt: STAMP,
        };
        team.invitations.push(invitation);
        return [201, { invitation }];
      }
      if ((match = rest.match(/^\/members\/([^/]+)$/))) {
        const target = team.members.find((m) => m.userId === match[1]);
        if (!target) return [404, 'NOT_FOUND'];
        if (target.role === 'owner') return [409, 'OWNER_PROTECTED'];
        if (method === 'PATCH') {
          target.role = body.role;
          return [200, { member: target }];
        }
        team.members = team.members.filter((m) => m !== target);
        return [204];
      }
      if ((match = rest.match(/^\/invitations\/([^/]+)$/))) {
        team.invitations = team.invitations.filter((i) => i.id !== match[1]);
        return [204];
      }
    }
    if (method === 'GET' && path === '/invitations') {
      return [200, { invitations: myInvitations }];
    }
    if ((match = path.match(/^\/invitations\/([^/]+)\/(accept|decline)$/))) {
      const invitation = myInvitations.find((i) => i.id === match[1]);
      if (!invitation) return [404, 'NOT_FOUND'];
      myInvitations = myInvitations.filter((i) => i !== invitation);
      if (match[2] === 'decline') return [204];
      const joined = business({
        id: String(nextId++),
        name: invitation.businessName,
        role: invitation.role,
      });
      workspace.set(joined.id, joined);
      teams.set(joined.id, { members: [], invitations: [] });
      return [200, { business: { id: joined.id, name: joined.name, role: joined.role } }];
    }
    return null;
  }

  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
    const parsedUrl = new URL(String(url), 'http://localhost');
    const path = parsedUrl.pathname.replace(/^\/api\/v1/, '');
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    const headers = init.headers ?? {};
    calls.push({ method, path, body, headers });

    const key = `${method} ${path}`;
    if (routes[key]) {
      const [status, json] = await routes[key]({
        body,
        headers,
        signal: init.signal,
        searchParams: parsedUrl.searchParams,
      });
      if (status < 400 && json?.user) current = json.user;
      return status >= 400 && typeof json === 'string'
        ? apiError(status, json)
        : respond(status, json);
    }
    switch (key) {
      case 'GET /auth/csrf':
        return respond(200, { csrfToken: TEST_CSRF });
      case 'GET /auth/me':
        return current ? respond(200, { user: current }) : apiError(401, 'UNAUTHENTICATED');
      case 'POST /auth/refresh':
        return apiError(401, 'UNAUTHENTICATED');
      case 'POST /auth/logout':
      case 'POST /auth/logout-all':
        current = null;
        return respond(204);
      default:
        break;
    }
    if (!current) return apiError(401, 'UNAUTHENTICATED');
    const result = handle(method, path, body, parsedUrl.searchParams);
    if (!result) return apiError(404, 'NOT_FOUND');
    const [status, json] = result;
    return typeof json === 'string' ? apiError(status, json) : respond(status, json);
  });
  return { calls, spy, signOut: () => (current = null), workspace, teams, messenger: inbox };
}
