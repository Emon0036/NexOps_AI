import cookieParser from 'cookie-parser';
import express, { Router } from 'express';
import { requireCsrfToken, requireTrustedOrigin } from './middleware/csrf.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandlers.js';
import { requestContext } from './middleware/requestContext.js';
import { apiRateLimit, corsPolicy, securityHeaders } from './middleware/security.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { businessRoutes } from './modules/businesses/businesses.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { messengerRoutes } from './modules/messenger/messenger.routes.js';
import { metaOAuthRoutes } from './modules/metaOAuth/metaOAuth.routes.js';
import { aiRoutes } from './modules/ai/ai.routes.js';
import { operationsRoutes } from './modules/operations/operations.routes.js';
import {
  META_WEBHOOK_BODY_LIMIT,
  metaWebhookRoutes,
} from './modules/webhooks/metaWebhook.routes.js';
import { registerRoutes } from './routing/registerRoutes.js';

export const JSON_BODY_LIMIT = '100kb';

/**
 * All /api/v1 route definitions. Every route goes through registerRoutes, which applies the
 * authentication, membership and permission middleware its access level requires and requires that the request is not a state-changing request from an untrusted origin. This prevents
 * public routes that are not on the explicit allowlist.
 * @param {{ db: import('mysql2/promise').Pool, config: import('./config/env.js').AppConfig }} deps
 */
export function apiRouteDefinitions(deps) {
  return [
    ...healthRoutes(deps),
    ...authRoutes(deps),
    ...businessRoutes(deps),
    ...operationsRoutes(deps),
    ...messengerRoutes(deps),
    ...metaOAuthRoutes(deps),
    ...aiRoutes(deps),
    ...metaWebhookRoutes(deps),
  ];
}

/**
 * Builds the Express application without opening a port, so tests can import it directly.
 * `extraRoutes` lets tests register fixture routes through the same registry and guards.
 * @param {{
 *   config: import('./config/env.js').AppConfig,
 *   logger: import('pino').Logger,
 *   db: import('mysql2/promise').Pool,
 *   extraRoutes?: import('./routing/registerRoutes.js').RouteDefinition[],
 * }} deps
 */
export function createApp({ config, logger, db, extraRoutes = [] }) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxyHops);

  app.use(requestContext(logger));
  app.use(securityHeaders());
  app.use(corsPolicy(config));
  app.use('/api', apiRateLimit());
  app.use(cookieParser());
  app.use(
    '/api/v1/webhooks/meta',
    express.raw({ type: 'application/json', limit: META_WEBHOOK_BODY_LIMIT }),
  );
  app.use(express.json({ limit: JSON_BODY_LIMIT }));
  // Deny by default: every state-changing API request needs the exact app Origin and a valid
  // CSRF token, including login, register, refresh and logout.
  app.use('/api', requireTrustedOrigin(config), requireCsrfToken(config));

  const router = Router();
  const inventory = registerRoutes(
    router,
    [...apiRouteDefinitions({ db, config }), ...extraRoutes],
    {
      db,
      config,
    },
  );
  app.locals.routeInventory = inventory;
  app.use('/api/v1', router);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
