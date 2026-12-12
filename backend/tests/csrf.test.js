import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { csrfTokenFor } from '../src/middleware/csrf.js';
import { TEST_ORIGIN, buildTestApp, testConfig } from './helpers.js';

const app = buildTestApp();

function cookieLine(res, name) {
  return (res.headers['set-cookie'] ?? []).find((line) => line.startsWith(`${name}=`));
}

async function csrfSession() {
  const agent = request.agent(app);
  const res = await agent.get('/api/v1/auth/csrf');
  return { agent, token: res.body.csrfToken, res };
}

describe('GET /api/v1/auth/csrf', () => {
  it('issues an HttpOnly SameSite=Lax key cookie and its token, uncached', async () => {
    const { res, token } = await csrfSession();
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const cookie = cookieLine(res, 'nexops_csrf');
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).not.toContain(token);
  });

  it('returns the same token while the key cookie is kept', async () => {
    const { agent, token } = await csrfSession();
    const again = await agent.get('/api/v1/auth/csrf');
    expect(again.body.csrfToken).toBe(token);
  });

  it('uses Secure __Host- cookies when the app origin is https', async () => {
    const secureApp = buildTestApp({ APP_ORIGIN: 'https://app.example.com' });
    const res = await request(secureApp).get('/api/v1/auth/csrf');
    const cookie = cookieLine(res, '__Host-nexops_csrf');
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).not.toMatch(/Domain=/);
  });
});

describe('Origin and CSRF checks on state-changing requests', () => {
  it.each([
    ['no Origin', {}],
    ['another origin', { Origin: 'https://evil.example' }],
    ['the literal string null', { Origin: 'null' }],
    ['a look-alike origin', { Origin: `${TEST_ORIGIN}.evil.example` }],
  ])('rejects %s with 403 ORIGIN_NOT_ALLOWED', async (label, headers) => {
    const { agent, token } = await csrfSession();
    const res = await agent
      .post('/api/v1/auth/login')
      .set({ ...headers, 'X-CSRF-Token': token })
      .send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ORIGIN_NOT_ALLOWED');
  });

  it('rejects DELETE and other unsafe methods on any path, even unknown ones', async () => {
    for (const [method, path] of [
      ['delete', '/api/v2/health'],
      ['post', '/api/v1/health'],
      ['patch', '/api/v1/x'],
    ]) {
      const res = await request(app)[method](path);
      expect(res.status, `${method} ${path}`).toBe(403);
    }
  });

  it.each([
    ['a missing token', () => ({})],
    ['a wrong token', () => ({ 'X-CSRF-Token': 'A'.repeat(43) })],
    [
      'a token for another key',
      () => ({ 'X-CSRF-Token': csrfTokenFor(testConfig().auth, 'B'.repeat(43)) }),
    ],
  ])('rejects %s with 403 CSRF_INVALID', async (label, headers) => {
    const { agent } = await csrfSession();
    const res = await agent
      .post('/api/v1/auth/login')
      .set({ Origin: TEST_ORIGIN, ...headers() })
      .send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
  });

  it('rejects a valid token sent without its key cookie', async () => {
    const { token } = await csrfSession();
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set({ Origin: TEST_ORIGIN, 'X-CSRF-Token': token })
      .send({});
    expect(res.body.error.code).toBe('CSRF_INVALID');
  });

  it('lets a request with the app Origin and a matching token through to the route', async () => {
    const { agent, token } = await csrfSession();
    const res = await agent
      .post('/api/v1/does-not-exist')
      .set({ Origin: TEST_ORIGIN, 'X-CSRF-Token': token })
      .send({});
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('does not require CSRF for safe methods', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
  });
});
