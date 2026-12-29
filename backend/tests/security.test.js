import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { sanitizeAuditMetadata } from '../src/modules/audit/audit.repository.js';
import { registerRoutes, PUBLIC_ROUTES } from '../src/routing/registerRoutes.js';
import { hasCapability, ROLE_CAPABILITIES } from '../src/shared/security/permissions.js';
import {
  hashPassword,
  newPasswordSchema,
  verifyPassword,
} from '../src/shared/security/passwords.js';
import { signAccessToken, verifyAccessToken } from '../src/shared/security/tokens.js';
import { buildTestApp, testConfig } from './helpers.js';

const { auth } = testConfig();
const key = new TextEncoder().encode(auth.jwtAccessSecret);

function craft({
  alg = 'HS256',
  secret = key,
  claims = {},
  issuer = auth.jwtIssuer,
  audience = auth.jwtAudience,
  exp = '15m',
  sub = '1',
} = {}) {
  return new SignJWT({ sid: '1', ...claims })
    .setProtectedHeader({ alg, typ: 'JWT' })
    .setSubject(sub)
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(exp)
    .setJti('test-jti')
    .sign(secret);
}

describe('role capability policy', () => {
  it('follows the documented role policy', () => {
    expect(hasCapability('owner', 'team.manage')).toBe(true);
    expect(hasCapability('owner', 'channels.manage')).toBe(true);
    expect(hasCapability('manager', 'inbox.reply')).toBe(true);
    expect(hasCapability('manager', 'team.manage')).toBe(false);
    expect(hasCapability('manager', 'channels.manage')).toBe(false);
    expect(hasCapability('agent', 'inbox.reply')).toBe(true);
    expect(hasCapability('agent', 'ai.suggest')).toBe(true);
    expect(hasCapability('agent', 'finance.read')).toBe(false);
    expect(hasCapability('agent', 'products.write')).toBe(false);
    // Bulk personal data: owners and managers only.
    for (const capability of ['accounts.read', 'data.export'])
      expect(
        ['owner', 'manager', 'agent', 'viewer'].map((r) => hasCapability(r, capability)),
      ).toEqual([true, true, false, false]);
    expect(hasCapability('viewer', 'overview.read')).toBe(true);
    expect(hasCapability('viewer', 'inbox.read')).toBe(false);
    expect(hasCapability('viewer', 'customers.read')).toBe(false);
  });

  it('denies unknown roles, unknown capabilities and prototype keys', () => {
    expect(hasCapability('admin', 'business.read')).toBe(false);
    expect(hasCapability('superuser', 'team.manage')).toBe(false);
    expect(hasCapability('__proto__', 'business.read')).toBe(false);
    expect(hasCapability('constructor', 'business.read')).toBe(false);
    expect(hasCapability('owner', 'everything')).toBe(false);
  });

  it('gives each role a strict superset of the role below it', () => {
    const [owner, manager, agent] = ['owner', 'manager', 'agent'].map((r) => ROLE_CAPABILITIES[r]);
    for (const capability of manager) expect(owner.has(capability)).toBe(true);
    for (const capability of agent) expect(manager.has(capability)).toBe(true);
  });
});

describe('access tokens', () => {
  it('round-trips user and session IDs', async () => {
    const token = await signAccessToken(auth, { userId: '42', sessionId: '7' });
    expect(await verifyAccessToken(auth, token)).toEqual({ userId: '42', sessionId: '7' });
  });

  it.each([
    ['expired', () => craft({ exp: Math.floor(Date.now() / 1000) - 60 })],
    ['wrong issuer', () => craft({ issuer: 'someone-else' })],
    ['wrong audience', () => craft({ audience: 'other-app' })],
    ['wrong secret', () => craft({ secret: new TextEncoder().encode('x'.repeat(48)) })],
    ['different algorithm (HS512)', () => craft({ alg: 'HS512' })],
    ['non-numeric subject', () => craft({ sub: 'admin' })],
    ['non-numeric session', () => craft({ claims: { sid: '1 OR 1=1' } })],
  ])('rejects a token with %s', async (label, make) => {
    expect(await verifyAccessToken(auth, await make())).toBeNull();
  });

  it('rejects unsigned (alg none), tampered and junk tokens', async () => {
    const valid = await signAccessToken(auth, { userId: '1', sessionId: '1' });
    const [header, payload, signature] = valid.split('.');
    const none = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${payload}.`;
    const elevated = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url')), sub: '2' }),
    ).toString('base64url');
    for (const token of [
      none,
      `${header}.${elevated}.${signature}`,
      'not-a-jwt',
      '',
      undefined,
      'a'.repeat(5000),
    ]) {
      expect(await verifyAccessToken(auth, token)).toBeNull();
    }
  });
});

describe('password policy', () => {
  it('rejects short, too-long (over 72 bytes), blank and common passwords without echoing them', () => {
    const cases = ['short', 'é'.repeat(37), ' '.repeat(12), 'Password123'];
    for (const value of cases) {
      const result = newPasswordSchema.safeParse(value);
      expect(result.success, value).toBe(false);
      expect(JSON.stringify(result.error.issues.map((i) => i.message))).not.toContain(
        value.trim() || 'x'.repeat(99),
      );
    }
    expect(newPasswordSchema.safeParse('a-good long passphrase').success).toBe(true);
  });

  it('never matches a password over 72 bytes, even when its first 72 bytes match', async () => {
    const base = 'x'.repeat(72);
    const hash = await hashPassword(base, 4);
    expect(await verifyPassword(base, hash, 4)).toBe(true);
    expect(await verifyPassword(`${base}extra`, hash, 4)).toBe(false);
  });

  it('returns false for an unknown account after doing comparable work', async () => {
    expect(await verifyPassword('anything-at-all', null, 4)).toBe(false);
  });
});

describe('audit metadata', () => {
  it('drops sensitive keys and non-scalar values', () => {
    expect(
      sanitizeAuditMetadata({
        reason: 'password',
        password: 'pw',
        refreshToken: 't',
        apiKey: 'k',
        passwordHash: 'h',
        nested: { a: 1 },
        count: 3,
      }),
    ).toEqual({ reason: 'password', count: 3 });
    expect(sanitizeAuditMetadata({ token: 'x' })).toBeNull();
  });
});

describe('route registration policy', () => {
  const deps = { db: {}, config: testConfig() };
  const handler = () => {};
  const register = (route) => registerRoutes({ get() {}, post() {} }, [route], deps);

  it.each([
    [{ method: 'get', path: '/secret', access: 'public', handler }, /not in PUBLIC_ROUTES/],
    [
      { method: 'get', path: '/businesses/:businessId/orders', access: 'business', handler },
      /known capability/,
    ],
    [
      {
        method: 'get',
        path: '/businesses/:businessId/orders',
        access: 'business',
        capability: 'orders.everything',
        handler,
      },
      /known capability/,
    ],
    [
      { method: 'get', path: '/businesses/:businessId/orders', access: 'authenticated', handler },
      /must use access 'business'/,
    ],
    [
      { method: 'get', path: '/orders', access: 'business', capability: 'orders.read', handler },
      /must start with/,
    ],
    [
      { method: 'get', path: '/me', access: 'authenticated', capability: 'orders.read', handler },
      /only valid for business/,
    ],
    [{ method: 'get', path: '/me', handler }, /access must be/],
    [{ method: 'get', path: '/me', access: 'admin', handler }, /access must be/],
    [{ method: 'trace', path: '/me', access: 'authenticated', handler }, /unsupported method/],
    [
      { method: 'get', path: '/businesses', access: 'customer', handler },
      /customer routes must start/,
    ],
    [
      { method: 'get', path: '/storefronts/:slug/products', access: 'customer', handler },
      /customer routes must start/,
    ],
  ])('refuses %o', (route, pattern) => {
    expect(() => register(route)).toThrow(pattern);
  });

  it('refuses the same route twice', () => {
    const route = { method: 'get', path: '/me', access: 'authenticated', handler };
    expect(() => registerRoutes({ get() {} }, [route, route], deps)).toThrow(/registered twice/);
  });

  it('serves exactly the allowlisted public routes; everything else needs a session', () => {
    const inventory = buildTestApp().locals.routeInventory;
    const publicRoutes = inventory
      .filter((r) => r.access === 'public')
      .map((r) => `${r.method} ${r.path}`);
    expect(publicRoutes.sort()).toEqual([...PUBLIC_ROUTES].sort());
    const protectedRoutes = inventory
      .filter((r) => r.access !== 'public')
      .map((r) => `${r.method} ${r.path} ${r.access}${r.capability ? ` ${r.capability}` : ''}`);
    expect(protectedRoutes.sort()).toEqual(
      [
        'GET /businesses/:businessId/storefront/promotions business storefront.read',
        'POST /businesses/:businessId/storefront/promotions business storefront.manage',
        'POST /businesses/:businessId/storefront/promotions/preview business storefront.read',
        'PUT /businesses/:businessId/storefront/promotions/:promotionId business storefront.manage',
        'PATCH /businesses/:businessId/storefront/promotions/:promotionId/status business storefront.manage',
        'DELETE /businesses/:businessId/storefront/promotions/:promotionId business storefront.manage',
        'GET /businesses/:businessId/storefront/content business storefront.read',
        'POST /businesses/:businessId/storefront/content business storefront.edit',
        'PUT /businesses/:businessId/storefront/content/:entryId business storefront.edit',
        'PATCH /businesses/:businessId/storefront/content/:entryId/status business storefront.publish',
        'DELETE /businesses/:businessId/storefront/content/:entryId business storefront.edit',
        'GET /businesses/:businessId/storefront/reviews business storefront.read',
        'PATCH /businesses/:businessId/storefront/reviews/:reviewId business products.write',
        'GET /businesses/:businessId/storefront/questions business storefront.read',
        'PATCH /businesses/:businessId/storefront/questions/:questionId business products.write',
        'GET /businesses/:businessId/storefront/contact-messages business inbox.read',
        'PATCH /businesses/:businessId/storefront/contact-messages/:messageId business inbox.reply',
        'DELETE /businesses/:businessId/storefront/contact-messages/:messageId business inbox.manage',
        'GET /businesses/:businessId/storefront/newsletter business storefront.read',
        'GET /auth/me authenticated',
        'POST /auth/logout authenticated',
        'POST /auth/logout-all authenticated',
        'POST /auth/change-password authenticated',
        'GET /businesses authenticated',
        'POST /businesses authenticated',
        'GET /invitations authenticated',
        'POST /invitations/:invitationId/accept authenticated',
        'POST /invitations/:invitationId/decline authenticated',
        'GET /businesses/:businessId business business.read',
        'PATCH /businesses/:businessId business business.update',
        'GET /businesses/:businessId/overview business overview.read',
        'GET /businesses/:businessId/members business team.read',
        'POST /businesses/:businessId/members business team.manage',
        'PATCH /businesses/:businessId/members/:userId business team.manage',
        'DELETE /businesses/:businessId/members/:userId business team.manage',
        'DELETE /businesses/:businessId/invitations/:invitationId business team.manage',
        'GET /businesses/:businessId/products business products.read',
        'POST /businesses/:businessId/products business products.write',
        'GET /businesses/:businessId/products/:id business products.read',
        'PATCH /businesses/:businessId/products/:id business products.write',
        'GET /businesses/:businessId/storefront business storefront.read',
        'PUT /businesses/:businessId/storefront business storefront.manage',
        'PATCH /businesses/:businessId/storefront/status business storefront.manage',
        'GET /businesses/:businessId/storefront/products business storefront.read',
        'PATCH /businesses/:businessId/storefront/products/:productId business products.write',
        'GET /businesses/:businessId/storefront/pages business storefront.read',
        'POST /businesses/:businessId/storefront/pages business storefront.manage',
        'PATCH /businesses/:businessId/storefront/pages/:linkId business storefront.manage',
        'POST /businesses/:businessId/storefront/pages/:linkId/verify business storefront.manage',
        'DELETE /businesses/:businessId/storefront/pages/:linkId business storefront.manage',
        'GET /businesses/:businessId/storefront/collections business storefront.read',
        'POST /businesses/:businessId/storefront/collections business products.write',
        'PATCH /businesses/:businessId/storefront/collections/:collectionId business products.write',
        'DELETE /businesses/:businessId/storefront/collections/:collectionId business products.write',
        'GET /businesses/:businessId/storefront/families business storefront.read',
        'POST /businesses/:businessId/storefront/families business products.write',
        'PATCH /businesses/:businessId/storefront/families/:familyId business products.write',
        'DELETE /businesses/:businessId/storefront/families/:familyId business products.write',
        'GET /businesses/:businessId/storefront/sources business storefront.manage',
        'GET /businesses/:businessId/storefront/sources/:sourceBusinessId/products business storefront.manage',
        'POST /businesses/:businessId/storefront/listings business storefront.manage',
        'GET /businesses/:businessId/storefront/listings business storefront.read',
        'PATCH /businesses/:businessId/storefront/listings/:listingId business products.write',
        'DELETE /businesses/:businessId/storefront/listings/:listingId business storefront.manage',
        'POST /businesses/:businessId/storefront/bulk business products.write',
        'GET /businesses/:businessId/storefront/editor business storefront.read',
        'GET /businesses/:businessId/storefront/editor/revisions business storefront.read',
        'PUT /businesses/:businessId/storefront/editor/draft business storefront.edit',
        'POST /businesses/:businessId/storefront/editor/preview business storefront.edit',
        'POST /businesses/:businessId/storefront/editor/revisions/:revisionId/restore business storefront.edit',
        'POST /businesses/:businessId/storefront/editor/reset business storefront.edit',
        'POST /businesses/:businessId/storefront/editor/publish business storefront.publish',
        'POST /storefronts/:slug/account/email/resend customer',
        'GET /storefronts/:slug/account/shopping customer',
        'POST /storefronts/:slug/account/shopping/merge customer',
        'PUT /storefronts/:slug/account/shopping customer',
        'PATCH /storefronts/:slug/account/profile customer',
        'POST /storefronts/:slug/account/password customer',
        'POST /storefronts/:slug/account/delete customer',
        'POST /storefronts/:slug/account/email customer',
        'GET /storefronts/:slug/account/addresses customer',
        'POST /storefronts/:slug/account/addresses customer',
        'PATCH /storefronts/:slug/account/addresses/:addressId customer',
        'POST /storefronts/:slug/account/addresses/:addressId/default customer',
        'DELETE /storefronts/:slug/account/addresses/:addressId customer',
        'GET /businesses/:businessId/web-chats business inbox.read',
        'GET /businesses/:businessId/web-chats/:chatId business inbox.read',
        'POST /businesses/:businessId/web-chats/:chatId/messages business inbox.reply',
        'PATCH /businesses/:businessId/web-chats/:chatId business inbox.reply',
        'DELETE /businesses/:businessId/web-chats/:chatId business inbox.manage',
        'POST /businesses/:businessId/media business products.write',
        'GET /businesses/:businessId/media/:mediaId/content business products.read',
        'GET /businesses/:businessId/external-stores business channels.manage',
        'POST /businesses/:businessId/external-stores business channels.manage',
        'GET /businesses/:businessId/inventory business inventory.read',
        'GET /businesses/:businessId/inventory/alerts business inventory.read',
        'POST /businesses/:businessId/inventory/adjustments business inventory.adjust',
        'GET /businesses/:businessId/customer-accounts business accounts.read',
        'GET /businesses/:businessId/cancellations business accounts.read',
        'GET /businesses/:businessId/sold-products business finance.read',
        'GET /businesses/:businessId/defects business inventory.read',
        'POST /businesses/:businessId/exports/:kind business data.export',
        'GET /businesses/:businessId/customers business customers.read',
        'POST /businesses/:businessId/customers business customers.write',
        'GET /businesses/:businessId/customers/:id business customers.read',
        'PATCH /businesses/:businessId/customers/:id business customers.write',
        'POST /businesses/:businessId/customers/:id/erase business customers.erase',
        'GET /businesses/:businessId/customers/:id/orders-summary business orders.read',
        'GET /businesses/:businessId/orders business orders.read',
        'POST /businesses/:businessId/orders business orders.write',
        'GET /businesses/:businessId/orders/:id business orders.read',
        'PATCH /businesses/:businessId/orders/:id/status business orders.write',
        'PATCH /businesses/:businessId/orders/:id/payment-status business orders.write',
        'PATCH /businesses/:businessId/orders/:id/delivery business orders.write',
        // Commerce 2.2 E03: partial returns, lines supplied to another store, own orders.
        'POST /businesses/:businessId/orders/:id/returns business orders.write',
        'GET /businesses/:businessId/fulfillment business orders.read',
        'PATCH /businesses/:businessId/fulfillment/:id business orders.write',
        // Commerce 2.2 E07: requests, refunds, reorder and email choices.
        'GET /businesses/:businessId/order-filters business orders.read',
        'POST /businesses/:businessId/orders/:id/refunds business orders.write',
        'POST /businesses/:businessId/orders/:id/requests/:requestId/decision business orders.write',
        'POST /businesses/:businessId/orders/:id/requests/:requestId/received business orders.write',
        'POST /storefronts/:slug/account/orders/:orderNumber/requests customer',
        'POST /storefronts/:slug/account/orders/:orderNumber/requests/:requestId/withdraw customer',
        'POST /storefronts/:slug/account/orders/:orderNumber/reorder customer',
        'PATCH /storefronts/:slug/account/notifications customer',
        'GET /storefronts/:slug/account/orders customer',
        'GET /storefronts/:slug/account/orders/:orderNumber customer',
        'GET /businesses/:businessId/expenses business finance.read',
        'POST /businesses/:businessId/expenses business finance.write',
        'PATCH /businesses/:businessId/expenses/:id business finance.write',
        'DELETE /businesses/:businessId/expenses/:id business finance.write',
        'GET /businesses/:businessId/analytics business analytics.read',
        'GET /businesses/:businessId/audit business audit.read',
        'GET /businesses/:businessId/channels business channels.read',
        'POST /businesses/:businessId/channels/:channelId/sync business inbox.manage',
        'DELETE /businesses/:businessId/channels/:channelId business channels.manage',
        'POST /businesses/:businessId/channels/meta/oauth business channels.manage',
        'POST /businesses/:businessId/channels/meta/oauth/:flowId/pages business channels.manage',
        'POST /oauth/meta/callback authenticated',
        'GET /businesses/:businessId/conversations business inbox.read',
        'GET /businesses/:businessId/conversations/:conversationId/messages business inbox.read',
        'POST /businesses/:businessId/conversations/:conversationId/messages business inbox.reply',
        'POST /businesses/:businessId/conversations/:conversationId/unknown-delivery/acknowledge business inbox.manage',
        'PATCH /businesses/:businessId/channels/:channelId/scan-mode business inbox.manage',
        'PATCH /businesses/:businessId/conversations/:conversationId/status business inbox.manage',
        'GET /businesses/:businessId/ai/settings business ai.suggest',
        'PATCH /businesses/:businessId/ai/settings business ai.configure',
        'GET /businesses/:businessId/ai/usage business ai.configure',
        'GET /businesses/:businessId/ai/knowledge business ai.configure',
        'POST /businesses/:businessId/ai/knowledge business ai.configure',
        'PATCH /businesses/:businessId/ai/knowledge/:knowledgeId business ai.configure',
        'DELETE /businesses/:businessId/ai/knowledge/:knowledgeId business ai.configure',
        'POST /businesses/:businessId/conversations/:conversationId/ai-suggestion business ai.suggest',
        'POST /businesses/:businessId/ai/test business ai.configure',
        'GET /businesses/:businessId/ai/copilot business orders.read',
        'POST /businesses/:businessId/ai/copilot business orders.read',
        'GET /businesses/:businessId/inventory/movements business inventory.read',
        'POST /businesses/:businessId/ai/assistant business ai.configure',
      ].sort(),
    );
  });
});
