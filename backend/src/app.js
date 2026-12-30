import { externalRoutes } from './modules/external/external.routes.js';
import cookieParser from 'cookie-parser';
import express, { Router } from 'express';
import { requireCsrfToken, requireTrustedOrigin } from './middleware/csrf.js';
import { clientIpFromHeader } from './middleware/clientIp.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandlers.js';
import { requestContext } from './middleware/requestContext.js';
import { apiRateLimit, corsPolicy, securityHeaders } from './middleware/security.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { businessRoutes } from './modules/businesses/businesses.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { messengerRoutes } from './modules/messenger/messenger.routes.js';
import { metaOAuthRoutes } from './modules/metaOAuth/metaOAuth.routes.js';
import { aiRoutes } from './modules/ai/ai.routes.js';
import { mediaRoutes } from './modules/media/media.routes.js';
import { operationsRoutes } from './modules/operations/operations.routes.js';
import { recordsRoutes } from './modules/records/records.routes.js';
import { storeAccountRoutes } from './modules/storeAccounts/accounts.routes.js';
import { storefrontRoutes } from './modules/storefront/storefront.routes.js';
import { promotionRoutes } from './modules/promotions/promotions.routes.js';
import { storeContentRoutes } from './modules/storeContent/content.routes.js';
import { webChatRoutes } from './modules/webchat/webchat.routes.js';
import {
  META_WEBHOOK_BODY_LIMIT,
  metaWebhookRoutes,
} from './modules/webhooks/metaWebhook.routes.js';
import { registerRoutes } from './routing/registerRoutes.js';
import { createMailer } from './shared/mail/mailer.js';
import { createMediaStorage } from './shared/storage/mediaStorage.js';
import { createWebHost } from './web/webHost.js';

export const JSON_BODY_LIMIT = '100kb';

/**
 * All /api/v1 route definitions. Every route goes through registerRoutes, which applies the
 * authentication, membership and permission middleware its access level requires and refuses
 * public routes that are not on the explicit allowlist.
 * @param {{ db: import('./db/pool.js').PgPool, config: import('./config/env.js').AppConfig, storage?: import('./shared/storage/mediaStorage.js').MediaStorage, realtime?: { io: import('socket.io').Server | null }, mailer?: import('./shared/mail/mailer.js').Mailer, logger?: import('pino').Logger }} deps
 */
export function apiRouteDefinitions(deps) {
  const storage = deps.storage ?? createMediaStorage(deps.config.media, deps.db);
  return [
    ...healthRoutes(deps),
    ...authRoutes(deps),
    ...businessRoutes(deps),
    ...operationsRoutes(deps),
    ...recordsRoutes(deps),
    ...externalRoutes(deps),
    ...messengerRoutes(deps),
    ...metaOAuthRoutes(deps),
    ...aiRoutes(deps),
    ...storefrontRoutes(deps),
    ...storeAccountRoutes(deps),
    ...promotionRoutes(deps),
    ...storeContentRoutes(deps),
    ...webChatRoutes(deps),
    ...mediaRoutes({ ...deps, storage }),
    ...metaWebhookRoutes(deps),
  ];
}

/**
 * Builds the Express application without opening a port, so tests can import it directly.
 * `extraRoutes` lets tests register fixture routes through the same registry and guards.
 * @param {{
 *   config: import('./config/env.js').AppConfig,
 *   logger: import('pino').Logger,
 *   db: import('./db/pool.js').PgPool,
 *   extraRoutes?: import('./routing/registerRoutes.js').RouteDefinition[],
 *   mailer?: import('./shared/mail/mailer.js').Mailer,
 * }} deps
 */
export function createApp({ config, logger, db, extraRoutes = [], mailer }) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxyHops);

  app.use(requestContext(logger));
  if (config.clientIpHeader) app.use(clientIpFromHeader(config.clientIpHeader));
  app.use(securityHeaders());
  app.use(corsPolicy(config));
  // Public images have their own, higher limit (modules/media), since a catalog page loads many.
  app.use('/api', apiRateLimit({ skip: (req) => req.path.startsWith('/v1/media/') }));
  app.use(cookieParser());
  app.use(
    '/api/v1/webhooks/meta',
    express.raw({ type: 'application/json', limit: META_WEBHOOK_BODY_LIMIT }),
  );
  app.use(
    ['/api/v1/external/orders', '/api/v1/webhooks/woocommerce'],
    express.raw({
      type: ['application/json', 'application/x-www-form-urlencoded'],
      inflate: false,
      limit: '256kb',
    }),
  );
  app.use(express.json({ limit: JSON_BODY_LIMIT }));
  // Deny by default: every state-changing API request needs the exact app Origin and a valid
  // CSRF token, including login, register, refresh and logout.
  app.use('/api', requireTrustedOrigin(config), requireCsrfToken(config));

  // Socket.IO attaches to the HTTP server after the app exists; server.js fills this in.
  const realtime = { io: null };
  app.locals.realtime = realtime;

  const router = Router();
  const inventory = registerRoutes(
    router,
    [
      ...apiRouteDefinitions({
        db,
        config,
        realtime,
        logger,
        mailer: mailer ?? createMailer(config.mail, logger),
      }),
      ...extraRoutes,
    ],
    {
      db,
      config,
    },
  );
  app.locals.routeInventory = inventory;
  app.use('/api/v1', router);

  // Optional: serve the built frontend from this process (WEB_DIST_DIR). Off by default.
  const webHost = createWebHost({ config, db, logger });
  if (webHost) app.use(webHost);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
