import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { errorHandler, notFoundHandler } from '../src/middleware/errorHandlers.js';
import { requestContext } from '../src/middleware/requestContext.js';
import { apiRateLimit } from '../src/middleware/security.js';
import { AppError } from '../src/shared/errors.js';
import { createLogger } from '../src/shared/logger.js';
import { testConfig } from './helpers.js';

/**
 * The real error middleware mounted on a throwaway app with deliberately failing routes.
 * No failing routes exist in the production app, so they are composed here instead.
 */
function buildFailingApp(nodeEnv) {
  const config = testConfig({ NODE_ENV: nodeEnv, APP_ORIGIN: 'https://app.example.com' });
  const app = express();
  app.use(requestContext(createLogger(config)));
  app.get('/sync-crash', () => {
    throw new Error('SELECT password_hash FROM users WHERE id = 1 -- secret=hunter2');
  });
  app.get('/async-crash', async () => {
    throw new Error('connect ECONNREFUSED 10.0.0.5:5432 user=postgres');
  });
  app.get('/conflict', () => {
    throw new AppError(409, 'CONFLICT', 'Resource already exists.', { field: 'name' });
  });
  app.use('/limited', apiRateLimit({ limit: 1 }), (req, res) => res.json({ ok: true }));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

describe('central error handler', () => {
  it.each(['production', 'development'])(
    'sanitizes unexpected sync errors in %s',
    async (nodeEnv) => {
      const res = await request(buildFailingApp(nodeEnv)).get('/sync-crash');

      expect(res.status).toBe(500);
      expect(res.body).toEqual({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'An unexpected error occurred.',
          requestId: res.headers['x-request-id'],
        },
      });
      expect(res.text).not.toMatch(/SELECT|password|hunter2|stack|\.js:\d+/);
    },
  );

  it('sanitizes rejected async handlers in production', async () => {
    const res = await request(buildFailingApp('production')).get('/async-crash');

    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(res.text).not.toMatch(/ECONNREFUSED|10\.0\.0\.5|postgres/);
  });

  it('returns expected AppErrors with their status, code and details', async () => {
    const res = await request(buildFailingApp('production')).get('/conflict');

    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      code: 'CONFLICT',
      message: 'Resource already exists.',
      details: { field: 'name' },
    });
  });

  it('returns 429 in the standard envelope when the rate limit is exceeded', async () => {
    const app = buildFailingApp('production');
    await request(app).get('/limited').expect(200);
    const res = await request(app).get('/limited');

    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });
});
