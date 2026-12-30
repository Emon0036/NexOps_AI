import { rateLimit } from 'express-rate-limit';
import { currentOrNewCsrfToken, issueCsrfToken } from '../../middleware/csrf.js';
import { AppError } from '../../shared/errors.js';
import {
  clearSessionCookies,
  cookieNames,
  setSessionCookies,
} from '../../shared/security/cookies.js';
import {
  emailSchema,
  changePasswordBody,
  emptyBody,
  loginBody,
  registerBody,
} from './auth.schemas.js';
import * as service from './auth.service.js';

const FIFTEEN_MINUTES = 15 * 60_000;

/** Rate limiter returning the standard 429 envelope. In-memory: one process (see SECURITY.md). */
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

/** Per-account key for login throttling; falls back to a constant bucket for malformed input. */
function accountKey(req) {
  const parsed = emailSchema.safeParse(req.body?.email);
  return `login:${parsed.success ? parsed.data : 'invalid'}`;
}

/**
 * Authentication routes under /api/v1/auth. Every state-changing route is also covered by the
 * global Origin and CSRF checks in app.js.
 * @param {{ db: import('../../db/pool.js').PgPool, config: import('../../config/env.js').AppConfig }} deps
 * @returns {import('../../routing/registerRoutes.js').RouteDefinition[]}
 */
export function authRoutes({ db, config }) {
  const auth = config.auth;
  const deps = { db, auth };
  const names = cookieNames(auth);
  const context = (req) => ({
    requestId: req.id,
    presentedRefreshToken: req.cookies?.[names.refresh],
  });

  const loginIpLimit = limiter({ windowMs: FIFTEEN_MINUTES, limit: 20 });
  // Counts failures only, per normalized email, so one account cannot be brute-forced from many IPs.
  const loginAccountLimit = limiter({
    windowMs: FIFTEEN_MINUTES,
    limit: 5,
    skipSuccessfulRequests: true,
    keyGenerator: accountKey,
  });
  const registerLimit = limiter({ windowMs: 60 * 60_000, limit: 10 });
  const refreshLimit = limiter({ windowMs: FIFTEEN_MINUTES, limit: 60 });
  const passwordChangeLimit = limiter({
    windowMs: FIFTEEN_MINUTES,
    limit: 5,
    keyGenerator: (req) => `password:${req.auth.userId}`,
  });

  return [
    {
      method: 'get',
      path: '/auth/csrf',
      access: 'public',
      handler(req, res) {
        res
          .set('Cache-Control', 'no-store')
          .json({ csrfToken: currentOrNewCsrfToken(req, res, auth) });
      },
    },
    {
      method: 'post',
      path: '/auth/register',
      access: 'public',
      limits: [registerLimit],
      schemas: { body: registerBody },
      async handler(req, res) {
        const { user, tokens } = await service.register(deps, req.valid.body, context(req));
        setSessionCookies(res, auth, tokens);
        res
          .set('Cache-Control', 'no-store')
          .status(201)
          .json({ user, csrfToken: issueCsrfToken(res, auth) });
      },
    },
    {
      method: 'post',
      path: '/auth/login',
      access: 'public',
      limits: [loginIpLimit, loginAccountLimit],
      schemas: { body: loginBody },
      async handler(req, res) {
        const { user, tokens } = await service.login(deps, req.valid.body, context(req));
        setSessionCookies(res, auth, tokens);
        res.set('Cache-Control', 'no-store').json({ user, csrfToken: issueCsrfToken(res, auth) });
      },
    },
    {
      method: 'post',
      path: '/auth/refresh',
      access: 'public',
      limits: [refreshLimit],
      schemas: { body: emptyBody },
      async handler(req, res) {
        try {
          const tokens = await service.refresh(deps, req.cookies?.[names.refresh], {
            requestId: req.id,
          });
          setSessionCookies(res, auth, tokens);
          res.set('Cache-Control', 'no-store').status(204).end();
        } catch (error) {
          // A dead session must not leave cookies behind; a 409 race keeps the newer cookies.
          if (error instanceof AppError && error.status === 401) clearSessionCookies(res, auth);
          throw error;
        }
      },
    },
    {
      method: 'get',
      path: '/auth/me',
      access: 'authenticated',
      handler(req, res) {
        res.json({ user: req.auth.user });
      },
    },
    {
      method: 'post',
      path: '/auth/logout',
      access: 'authenticated',
      schemas: { body: emptyBody },
      async handler(req, res) {
        await service.logout(deps, req.auth, { requestId: req.id });
        clearSessionCookies(res, auth);
        res.status(204).end();
      },
    },
    {
      method: 'post',
      path: '/auth/logout-all',
      access: 'authenticated',
      schemas: { body: emptyBody },
      async handler(req, res) {
        await service.logoutAll(deps, req.auth, { requestId: req.id });
        clearSessionCookies(res, auth);
        res.status(204).end();
      },
    },
    {
      method: 'post',
      path: '/auth/change-password',
      access: 'authenticated',
      limits: [passwordChangeLimit],
      schemas: { body: changePasswordBody },
      async handler(req, res) {
        const { user, tokens } = await service.changePassword(deps, req.auth, req.valid.body, {
          requestId: req.id,
        });
        setSessionCookies(res, auth, tokens);
        res.json({ user });
      },
    },
  ];
}
