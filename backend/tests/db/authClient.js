import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createLogger } from '../../src/shared/logger.js';
import { TEST_ORIGIN, testConfig } from '../helpers.js';

export const STRONG_PASSWORD = 'correct horse battery';

/** The real app wired to the isolated test database. */
export function buildDbApp(pool, { overrides = {}, extraRoutes = [], mailer } = {}) {
  const config = testConfig(overrides);
  return {
    app: createApp({ config, logger: createLogger(config), db: pool, extraRoutes, mailer }),
    config,
  };
}

/**
 * A browser-like client: keeps cookies, fetches a CSRF token, and sends the app Origin and the
 * token on state-changing requests, as the frontend does.
 */
export async function browser(app) {
  const agent = request.agent(app);
  let csrf = (await agent.get('/api/v1/auth/csrf')).body.csrfToken;
  const send = async (method, path, body) => {
    const res = await agent[method](path)
      .set({ Origin: TEST_ORIGIN, 'X-CSRF-Token': csrf })
      .send(body ?? {});
    if (res.body?.csrfToken) csrf = res.body.csrfToken;
    return res;
  };
  return {
    agent,
    get: (path) => agent.get(path),
    post: (path, body) => send('post', path, body),
    patch: (path, body) => send('patch', path, body),
    put: (path, body) => send('put', path, body),
    delete: (path) => send('delete', path),
    get csrf() {
      return csrf;
    },
  };
}

/** A cookie from a response's Set-Cookie headers: `{ value, line }`, or undefined. */
export function setCookie(res, name) {
  const line = (res.headers['set-cookie'] ?? []).find((l) => l.startsWith(`${name}=`));
  if (!line) return undefined;
  return { value: decodeURIComponent(line.split(';')[0].slice(name.length + 1)), line };
}

/**
 * Sends POST /auth/refresh with an explicit refresh token, plus a fresh CSRF key and token, as a
 * second tab or an attacker holding a copied token would.
 */
export async function refreshWithToken(app, refreshToken) {
  const csrfRes = await request(app).get('/api/v1/auth/csrf');
  const csrfKey = setCookie(csrfRes, 'nexops_csrf').value;
  return request(app)
    .post('/api/v1/auth/refresh')
    .set({
      Origin: TEST_ORIGIN,
      'X-CSRF-Token': csrfRes.body.csrfToken,
      Cookie: `nexops_refresh=${refreshToken}; nexops_csrf=${csrfKey}`,
    })
    .send({});
}
