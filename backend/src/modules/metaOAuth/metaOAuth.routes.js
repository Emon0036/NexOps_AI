import { rateLimit } from 'express-rate-limit';
import { AppError } from '../../shared/errors.js';
import { emptyBody } from '../auth/auth.schemas.js';
import { businessParams, callbackBody, flowParams, selectPageBody } from './metaOAuth.schemas.js';
import * as service from './metaOAuth.service.js';

function perUserLimit(name, limit) {
  return rateLimit({
    windowMs: 15 * 60_000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => `meta-oauth-${name}:${req.auth.userId}`,
    handler(req, res, next) {
      next(new AppError(429, 'RATE_LIMITED', 'Too many Facebook connection attempts. Wait.'));
    },
  });
}

/**
 * Owner self-service Facebook Page connection. Start and select are owner-only business routes;
 * the callback is authenticated and finds its business from the server-side state record, then
 * rechecks ownership. All three are state-changing, so Origin and CSRF checks apply.
 * @param {{ db: import('../../db/pool.js').PgPool, config: import('../../config/env.js').AppConfig }} deps
 * @returns {import('../../routing/registerRoutes.js').RouteDefinition[]}
 */
export function metaOAuthRoutes({ db, config }) {
  const limitStart = perUserLimit('start', 10);
  const limitCallback = perUserLimit('callback', 20);
  const limitSelect = perUserLimit('select', 20);
  return [
    {
      method: 'post',
      path: '/businesses/:businessId/channels/meta/oauth',
      access: 'business',
      capability: 'channels.manage',
      limits: [limitStart],
      schemas: { params: businessParams, body: emptyBody },
      async handler(req, res) {
        res
          .status(201)
          .json(await service.startOAuth(db, config, req.membership, req.auth, req.id));
      },
    },
    {
      method: 'post',
      path: '/oauth/meta/callback',
      access: 'authenticated',
      limits: [limitCallback],
      schemas: { body: callbackBody },
      async handler(req, res) {
        res.json(await service.completeOAuth(db, config, req.auth, req.valid.body, req.id));
      },
    },
    {
      method: 'post',
      path: '/businesses/:businessId/channels/meta/oauth/:flowId/pages',
      access: 'business',
      capability: 'channels.manage',
      limits: [limitSelect],
      schemas: { params: flowParams, body: selectPageBody },
      async handler(req, res) {
        res
          .status(201)
          .json(
            await service.selectPage(
              db,
              config,
              req.membership,
              req.auth,
              req.valid.params.flowId,
              req.valid.body.pageId,
              req.id,
            ),
          );
      },
    },
  ];
}
