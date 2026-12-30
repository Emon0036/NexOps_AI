import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { parseDatabaseUrl } from '../src/config/database.js';
import { buildTestApp } from './helpers.js';

// The cloud database is reached through CLOUD_DATABASE_URL, Neon's direct
// (non-pooler) string. There is no CA certificate to configure anymore: the
// URL itself must demand sslmode=verify-full. (The cloud script additionally
// refuses a local host; that check lives with the script, not the parser.)
describe('CLOUD_DATABASE_URL', () => {
  const direct =
    'postgresql://nexops_owner:correct-horse-battery@ep-example-123.ap-southeast-1.aws.neon.tech/nexops_app?sslmode=verify-full&channel_binding=require';

  it('parses a direct Neon URL with verified TLS', () => {
    const { config, issues } = parseDatabaseUrl(
      { CLOUD_DATABASE_URL: direct },
      'CLOUD_DATABASE_URL',
    );
    expect(issues).toEqual([]);
    expect(config).toMatchObject({
      host: 'ep-example-123.ap-southeast-1.aws.neon.tech',
      port: 5432,
      database: 'nexops_app',
      sslMode: 'verify-full',
    });
  });

  it.each([
    'postgresql://nexops_owner:pw@ep-example-123.ap-southeast-1.aws.neon.tech/nexops_app',
    'postgresql://nexops_owner:pw@ep-example-123.ap-southeast-1.aws.neon.tech/nexops_app?sslmode=require',
  ])('refuses a cloud URL without verify-full: %s', (value) => {
    const { config, issues } = parseDatabaseUrl(
      { CLOUD_DATABASE_URL: value },
      'CLOUD_DATABASE_URL',
    );
    expect(config).toBeUndefined();
    expect(issues.join('\n')).toMatch(/CLOUD_DATABASE_URL/);
    expect(issues.join('\n')).not.toContain(':pw@');
  });

  it('names the variable when it is missing', () => {
    const { config, issues } = parseDatabaseUrl({}, 'CLOUD_DATABASE_URL');
    expect(config).toBeUndefined();
    expect(issues).toEqual([expect.stringMatching(/^CLOUD_DATABASE_URL:/)]);
  });
});

describe('visitor address behind the hosting platform', () => {
  const hits = async (app, headers) =>
    (await request(app).get('/api/v1/nowhere').set(headers)).headers.ratelimit;
  const remaining = (header) => Number(/r=(\d+)/.exec(header)[1]);

  it('counts each visitor separately by the platform header', async () => {
    const app = buildTestApp({ CLIENT_IP_HEADER: 'cf-connecting-ip', TRUST_PROXY_HOPS: '1' });
    const from = (ip) => ({ 'CF-Connecting-IP': ip, 'X-Forwarded-For': '198.51.100.1' });
    const first = remaining(await hits(app, from('203.0.113.1')));
    expect(remaining(await hits(app, from('203.0.113.1')))).toBe(first - 1);
    expect(remaining(await hits(app, from('203.0.113.2')))).toBe(first);
    // Not an address: Express's own value is used instead.
    expect(remaining(await hits(app, from('nonsense')))).toBe(first);
    expect(remaining(await hits(app, from('nonsense-2')))).toBe(first - 1);
  });

  it('ignores the header unless it is switched on', async () => {
    const app = buildTestApp();
    const first = remaining(await hits(app, { 'CF-Connecting-IP': '203.0.113.1' }));
    expect(remaining(await hits(app, { 'CF-Connecting-IP': '203.0.113.2' }))).toBe(first - 1);
  });
});
