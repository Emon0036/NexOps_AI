import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createDatabasePool } from '../src/db/pool.js';
import { createLogger } from '../src/shared/logger.js';
import { TEST_ORIGIN, buildTestApp, testConfig } from './helpers.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('GET /api/v1/health', () => {
  const app = buildTestApp();

  it('returns a minimal ok response', async () => {
    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('sets a server-generated request ID and ignores a client-supplied one', async () => {
    const res = await request(app).get('/api/v1/health').set('X-Request-Id', 'client-chosen-id');

    expect(res.headers['x-request-id']).toMatch(UUID_PATTERN);
    expect(res.headers['x-request-id']).not.toBe('client-chosen-id');
  });

  it('sends security headers and hides the framework', async () => {
    const res = await request(app).get('/api/v1/health');

    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('applies the API rate limit headers', async () => {
    const res = await request(app).get('/api/v1/health');

    expect(res.headers['ratelimit-policy']).toBeDefined();
  });
});

describe('unknown routes', () => {
  const app = buildTestApp();

  it.each([
    ['GET', '/api/v1/does-not-exist'],
    ['GET', '/'],
  ])('%s %s returns the 404 error envelope', async (method, path) => {
    const res = await request(app)[method.toLowerCase()](path);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'The requested resource was not found.',
        requestId: res.headers['x-request-id'],
      },
    });
  });
});

describe('request logging', () => {
  it('logs the full path without the query string', async () => {
    const lines = [];
    const config = testConfig({ LOG_LEVEL: 'info' });
    const logger = createLogger(config, { write: (line) => lines.push(JSON.parse(line)) });
    const app = createApp({ config, logger, db: createDatabasePool(config.database) });

    await request(app).get('/api/v1/health?token=should-not-be-logged');

    const entry = lines.find((line) => line.msg === 'request completed');
    expect(entry).toMatchObject({ method: 'GET', path: '/api/v1/health', status: 200 });
    expect(JSON.stringify(lines)).not.toContain('should-not-be-logged');
  });
});

describe('request body handling', () => {
  const app = buildTestApp();

  it('rejects malformed JSON with 400 and does not echo parser internals', async () => {
    const res = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{"broken": ');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
    expect(JSON.stringify(res.body)).not.toMatch(/SyntaxError|at .*\.js/);
  });

  it('rejects bodies over the size limit with 413', async () => {
    const res = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ data: 'x'.repeat(150 * 1024) }));

    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
});

describe('CORS policy', () => {
  const app = buildTestApp();

  it('allows the configured frontend origin with credentials', async () => {
    const res = await request(app).get('/api/v1/health').set('Origin', TEST_ORIGIN);

    expect(res.headers['access-control-allow-origin']).toBe(TEST_ORIGIN);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('never reflects an untrusted origin or uses a wildcard', async () => {
    const res = await request(app).get('/api/v1/health').set('Origin', 'https://evil.example');

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.headers['access-control-allow-credentials']).toBeUndefined();
  });

  it('answers preflight requests for the configured origin', async () => {
    const res = await request(app)
      .options('/api/v1/health')
      .set('Origin', TEST_ORIGIN)
      .set('Access-Control-Request-Method', 'POST');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-methods']).toContain('POST');
  });
});
