import { rateLimit } from 'express-rate-limit';
import { AppError } from '../../shared/errors.js';
import { createMailer } from '../../shared/mail/mailer.js';
import { emailSchema } from '../auth/auth.schemas.js';
import { createRequest, withdrawRequest } from '../operations/orderRequests.service.js';
import { getAccountOrder, listAccountOrders, reorder } from '../storefront/checkout.service.js';
import { findOpenOrFormerStore, findPublishedStore } from '../storefront/storefront.repository.js';
import {
  accountParams,
  addressBody,
  addressParams,
  addressPatchBody,
  deleteAccountBody,
  emailChangeBody,
  emptyBody,
  forgotBody,
  loginBody,
  notificationsBody,
  orderParams,
  ordersQuery,
  passwordBody,
  profileBody,
  registerBody,
  requestBody,
  requestParams,
  resetBody,
  shoppingBody,
  verifyBody,
} from './accounts.schemas.js';
import * as service from './accounts.service.js';
import * as shopping from './shopping.service.js';
import {
  accountStore,
  clearCustomerCookie,
  presentedCustomerToken,
  readCustomerSession,
  setCustomerCookie,
} from './customerSession.js';

const FIFTEEN_MINUTES = 15 * 60_000;
const HOUR = 60 * 60_000;

function limiter(options) {
  return rateLimit({
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ...options,
    handler(req, res, next) {
      next(new AppError(429, 'RATE_LIMITED', 'Too many attempts. Please wait and try again.'));
    },
  });
}

/** A per-store, per-email bucket; malformed input shares one bucket. */
const emailKey = (prefix) => (req) => {
  const parsed = emailSchema.safeParse(req.body?.email);
  return `${prefix}:${req.params.slug}:${parsed.success ? parsed.data : 'invalid'}`;
};

const notFound = () => new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');

async function storeFor(db, slug, find = findPublishedStore) {
  const row = await find(db, slug);
  if (!row) throw notFound();
  return accountStore(row);
}
/** Signing in and out keeps working after a store closes; registering does not. */
const accountStoreFor = (db, slug) => storeFor(db, slug, findOpenOrFormerStore);

/**
 * Customer account routes for one published store (Commerce 2.2 E01C), under
 * /storefronts/:slug/account. Sign-in, registration and recovery are public (and listed in
 * PUBLIC_ROUTES); everything else uses access 'customer', which requires a live customer session
 * of that store. Every route answers `Cache-Control: no-store`. The global Origin and CSRF checks
 * cover every state-changing request.
 * @param {{ db: import('../../db/pool.js').PgPool, config: import('../../config/env.js').AppConfig, mailer?: import('../../shared/mail/mailer.js').Mailer, logger?: import('pino').Logger }} deps
 * @returns {import('../../routing/registerRoutes.js').RouteDefinition[]}
 */
export function storeAccountRoutes({ db, config, mailer, logger }) {
  const deps = { db, config, logger, mailer: mailer ?? createMailer(config.mail, logger) };
  const base = '/storefronts/:slug/account';
  const ctx = (req) => ({ requestId: req.id, presentedToken: presentedCustomerToken(req, config) });

  const registerLimit = limiter({ windowMs: HOUR, limit: config.customers.registrationsPerHour });
  const loginIpLimit = limiter({ windowMs: FIFTEEN_MINUTES, limit: 20 });
  const loginAccountLimit = limiter({
    windowMs: FIFTEEN_MINUTES,
    limit: 5,
    skipSuccessfulRequests: true,
    keyGenerator: emailKey('customer-login'),
  });
  const recoveryIpLimit = limiter({ windowMs: FIFTEEN_MINUTES, limit: 10 });
  const recoveryEmailLimit = limiter({
    windowMs: HOUR,
    limit: 3,
    keyGenerator: emailKey('customer-recovery'),
  });
  const tokenLimit = limiter({ windowMs: FIFTEEN_MINUTES, limit: 20 });
  const sensitiveLimit = limiter({
    windowMs: FIFTEEN_MINUTES,
    limit: 5,
    keyGenerator: (req) => `customer-sensitive:${req.params.slug}:${req.customer.accountId}`,
  });
  const requestLimit = limiter({
    windowMs: FIFTEEN_MINUTES,
    limit: 10,
    keyGenerator: (req) => `customer-request:${req.params.slug}:${req.customer.accountId}`,
  });
  const resendLimit = limiter({
    windowMs: HOUR,
    limit: 3,
    keyGenerator: (req) => `customer-resend:${req.params.slug}:${req.customer.accountId}`,
  });

  const noStore = (res) => res.set('Cache-Control', 'no-store');

  return [
    {
      method: 'get',
      path: `${base}/session`,
      access: 'public',
      schemas: { params: accountParams },
      async handler(req, res) {
        noStore(res);
        req.store = await accountStoreFor(db, req.valid.params.slug);
        const session = await readCustomerSession(db, config, req);
        if (!session && presentedCustomerToken(req, config)) {
          clearCustomerCookie(res, config, req.store.slug);
        }
        res.json({ account: session ? service.publicAccount(session.account) : null });
      },
    },
    {
      method: 'post',
      path: `${base}/register`,
      access: 'public',
      limits: [registerLimit],
      schemas: { params: accountParams, body: registerBody },
      async handler(req, res) {
        noStore(res);
        const store = await storeFor(db, req.valid.params.slug);
        const { account, session } = await service.register(deps, store, req.valid.body, ctx(req));
        setCustomerCookie(res, config, store.slug, session);
        res.status(201).json({ account });
      },
    },
    {
      method: 'post',
      path: `${base}/login`,
      access: 'public',
      limits: [loginIpLimit, loginAccountLimit],
      schemas: { params: accountParams, body: loginBody },
      async handler(req, res) {
        noStore(res);
        const store = await accountStoreFor(db, req.valid.params.slug);
        const { account, session } = await service.login(deps, store, req.valid.body, ctx(req));
        setCustomerCookie(res, config, store.slug, session);
        res.json({ account });
      },
    },
    {
      method: 'post',
      path: `${base}/logout`,
      access: 'public',
      schemas: { params: accountParams, body: emptyBody },
      async handler(req, res) {
        noStore(res);
        const store = await accountStoreFor(db, req.valid.params.slug);
        await service.logout(deps, store, presentedCustomerToken(req, config));
        clearCustomerCookie(res, config, store.slug);
        res.status(204).end();
      },
    },
    {
      method: 'post',
      path: `${base}/password/forgot`,
      access: 'public',
      limits: [recoveryIpLimit, recoveryEmailLimit],
      schemas: { params: accountParams, body: forgotBody },
      async handler(req, res) {
        noStore(res);
        const store = await storeFor(db, req.valid.params.slug);
        await service.forgotPassword(deps, store, req.valid.body, ctx(req));
        res.status(202).json({
          message: 'If an account uses this email, we sent a link to reset the password.',
        });
      },
    },
    {
      method: 'post',
      path: `${base}/password/reset`,
      access: 'public',
      limits: [tokenLimit],
      schemas: { params: accountParams, body: resetBody },
      async handler(req, res) {
        noStore(res);
        const store = await storeFor(db, req.valid.params.slug);
        await service.resetPassword(deps, store, req.valid.body, ctx(req));
        clearCustomerCookie(res, config, store.slug);
        res.status(204).end();
      },
    },
    {
      method: 'post',
      path: `${base}/email/verify`,
      access: 'public',
      limits: [tokenLimit],
      schemas: { params: accountParams, body: verifyBody },
      async handler(req, res) {
        noStore(res);
        const store = await storeFor(db, req.valid.params.slug);
        res.json(await service.verifyEmail(deps, store, req.valid.body, ctx(req)));
      },
    },

    // --- Signed-in customer only -------------------------------------------------------------
    {
      method: 'get',
      path: `${base}/orders`,
      access: 'customer',
      formerStore: true,
      schemas: { params: accountParams, query: ordersQuery },
      async handler(req, res) {
        res.json(await listAccountOrders(db, req.store, req.customer, req.valid.query));
      },
    },
    {
      method: 'get',
      path: `${base}/orders/:orderNumber`,
      access: 'customer',
      formerStore: true,
      schemas: { params: orderParams },
      async handler(req, res) {
        res.json(await getAccountOrder(db, req.store, req.customer, req.valid.params.orderNumber));
      },
    },
    {
      // Asks the store to cancel the order or take items back; see operations/orderRequests.
      method: 'post',
      path: `${base}/orders/:orderNumber/requests`,
      access: 'customer',
      formerStore: true,
      limits: [requestLimit],
      schemas: { params: orderParams, body: requestBody },
      async handler(req, res) {
        const { orderNumber } = req.valid.params;
        await createRequest(db, req.store, req.customer, orderNumber, req.valid.body, ctx(req));
        res.status(201).json(await getAccountOrder(db, req.store, req.customer, orderNumber));
      },
    },
    {
      method: 'post',
      path: `${base}/orders/:orderNumber/requests/:requestId/withdraw`,
      access: 'customer',
      formerStore: true,
      schemas: { params: requestParams, body: emptyBody },
      async handler(req, res) {
        const { orderNumber, requestId } = req.valid.params;
        await withdrawRequest(db, req.store, req.customer, orderNumber, requestId, ctx(req));
        res.json(await getAccountOrder(db, req.store, req.customer, orderNumber));
      },
    },
    {
      method: 'post',
      path: `${base}/orders/:orderNumber/reorder`,
      access: 'customer',
      schemas: { params: orderParams, body: emptyBody },
      async handler(req, res) {
        res.json(await reorder(db, req.store, req.customer, req.valid.params.orderNumber));
      },
    },
    {
      method: 'patch',
      path: `${base}/notifications`,
      access: 'customer',
      schemas: { params: accountParams, body: notificationsBody },
      async handler(req, res) {
        const account = await service.updateNotifications(
          deps,
          req.store,
          req.customer,
          req.valid.body,
        );
        res.json({ account });
      },
    },
    {
      method: 'post',
      path: `${base}/email/resend`,
      access: 'customer',
      limits: [resendLimit],
      schemas: { params: accountParams, body: emptyBody },
      async handler(req, res) {
        res.json(await service.resendVerification(deps, req.store, req.customer));
      },
    },
    {
      method: 'get',
      path: `${base}/shopping`,
      access: 'customer',
      schemas: { params: accountParams },
      async handler(req, res) {
        noStore(res);
        res.json(await shopping.getShopping(db, req.store, req.customer));
      },
    },
    {
      method: 'post',
      path: `${base}/shopping/merge`,
      access: 'customer',
      schemas: { params: accountParams, body: shoppingBody },
      async handler(req, res) {
        noStore(res);
        res.json(await shopping.mergeShopping(db, req.store, req.customer, req.valid.body));
      },
    },
    {
      method: 'put',
      path: `${base}/shopping`,
      access: 'customer',
      schemas: { params: accountParams, body: shoppingBody },
      async handler(req, res) {
        noStore(res);
        res.json(await shopping.replaceShopping(db, req.store, req.customer, req.valid.body));
      },
    },
    {
      method: 'patch',
      path: `${base}/profile`,
      access: 'customer',
      schemas: { params: accountParams, body: profileBody },
      async handler(req, res) {
        const account = await service.updateProfile(deps, req.store, req.customer, req.valid.body);
        res.json({ account });
      },
    },
    {
      method: 'post',
      path: `${base}/password`,
      access: 'customer',
      limits: [sensitiveLimit],
      schemas: { params: accountParams, body: passwordBody },
      async handler(req, res) {
        const session = await service.changePassword(
          deps,
          req.store,
          req.customer,
          req.valid.body,
          ctx(req),
        );
        setCustomerCookie(res, config, req.store.slug, session);
        res.status(204).end();
      },
    },
    {
      // Also answers after the store closes, so nobody is stuck with an account there.
      method: 'post',
      path: `${base}/delete`,
      access: 'customer',
      formerStore: true,
      limits: [sensitiveLimit],
      schemas: { params: accountParams, body: deleteAccountBody },
      async handler(req, res) {
        await service.deleteAccount(deps, req.store, req.customer, req.valid.body, ctx(req));
        clearCustomerCookie(res, config, req.store.slug);
        res.status(204).end();
      },
    },
    {
      method: 'post',
      path: `${base}/email`,
      access: 'customer',
      limits: [sensitiveLimit],
      schemas: { params: accountParams, body: emailChangeBody },
      async handler(req, res) {
        await service.requestEmailChange(deps, req.store, req.customer, req.valid.body);
        res.status(202).json({ message: 'Open the link we sent to your new email to confirm it.' });
      },
    },
    {
      method: 'get',
      path: `${base}/addresses`,
      access: 'customer',
      schemas: { params: accountParams },
      async handler(req, res) {
        res.json({ addresses: await service.listAddresses(deps, req.store, req.customer) });
      },
    },
    {
      method: 'post',
      path: `${base}/addresses`,
      access: 'customer',
      schemas: { params: accountParams, body: addressBody },
      async handler(req, res) {
        const address = await service.createAddress(deps, req.store, req.customer, req.valid.body);
        res.status(201).json({ address });
      },
    },
    {
      method: 'patch',
      path: `${base}/addresses/:addressId`,
      access: 'customer',
      schemas: { params: addressParams, body: addressPatchBody },
      async handler(req, res) {
        const address = await service.updateAddress(
          deps,
          req.store,
          req.customer,
          req.valid.params.addressId,
          req.valid.body,
        );
        res.json({ address });
      },
    },
    {
      method: 'post',
      path: `${base}/addresses/:addressId/default`,
      access: 'customer',
      schemas: { params: addressParams, body: emptyBody },
      async handler(req, res) {
        const addresses = await service.setDefaultAddress(
          deps,
          req.store,
          req.customer,
          req.valid.params.addressId,
        );
        res.json({ addresses });
      },
    },
    {
      method: 'delete',
      path: `${base}/addresses/:addressId`,
      access: 'customer',
      schemas: { params: addressParams },
      async handler(req, res) {
        const addresses = await service.deleteAddress(
          deps,
          req.store,
          req.customer,
          req.valid.params.addressId,
        );
        res.json({ addresses });
      },
    },
  ];
}
