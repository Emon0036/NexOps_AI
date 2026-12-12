import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createDatabasePool } from '../src/db/pool.js';
import { createLogger } from '../src/shared/logger.js';
import { testConfig } from './helpers.js';

describe('GET /api/v1/health/ready without a reachable database', () => {
  it('returns a generic 503 and logs only the driver error code', async () => {
    const lines = [];
    const config = testConfig({ LOG_LEVEL: 'info' });
    const logger = createLogger(config, { write: (line) => lines.push(line) });
    const db = createDatabasePool(config.database);
    const app = createApp({ config, logger, db });

    try {
      const res = await request(app).get('/api/v1/health/ready');

      expect(res.status).toBe(503);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toEqual({ status: 'unavailable' });

      const logs = lines.join('');
      expect(logs).toContain('database ping failed');
      expect(logs).toContain('ECONNREFUSED');
      for (const detail of ['127.0.0.1', 'unit_test', 'unit-test-password', 'nexops_unreachable']) {
        expect(res.text).not.toContain(detail);
        expect(logs).not.toContain(detail);
      }
    } finally {
      await db.end();
    }
  });

  it('keeps the liveness probe independent of the database', async () => {
    const config = testConfig();
    const db = createDatabasePool(config.database);
    const res = await request(createApp({ config, logger: createLogger(config), db })).get(
      '/api/v1/health',
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    await db.end();
  });
});
