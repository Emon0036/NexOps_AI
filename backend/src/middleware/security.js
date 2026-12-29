import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { AppError } from '../shared/errors.js';

/**
 * Security headers for a JSON-only API. The API never serves HTML, so the CSP denies everything.
 */
export function securityHeaders() {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'same-origin' },
  });
}

/**
 * CORS restricted to the single configured frontend origin. Requests from other origins
 * receive no CORS headers, so browsers block them. No wildcard is ever used.
 * @param {{ appOrigin: string }} config
 */
export function corsPolicy(config) {
  const allowedOptions = {
    origin: config.appOrigin,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
    exposedHeaders: ['X-Request-Id'],
    maxAge: 600,
  };

  return cors((req, callback) => {
    const isAllowed = req.headers.origin === config.appOrigin;
    callback(null, isAllowed ? allowedOptions : { origin: false });
  });
}

/**
 * Baseline per-IP rate limit for the whole API. Stricter per-route limits
 * (login, password reset) are added with their features.
 * @param {{ windowMs?: number, limit?: number, skip?: (req: import('express').Request) => boolean }} [options]
 */
export function apiRateLimit({ windowMs = 60_000, limit = 300, skip } = {}) {
  return rateLimit({
    windowMs,
    limit,
    ...(skip ? { skip } : {}),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler(req, res, next) {
      next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.'));
    },
  });
}
