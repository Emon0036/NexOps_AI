import { describe, expect, it, vi } from 'vitest';
import { ApiError, apiRequest, onSessionExpired } from './apiClient.js';

function respondWith(status, body, headers = {}) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json', ...headers },
    }),
  );
}

/** fetch mock answering "METHOD /path" with queued [status, body] responses (last one repeats). */
function routeFetch(table) {
  const queues = Object.fromEntries(
    Object.entries(table).map(([key, value]) => [
      key,
      Array.isArray(value[0]) ? [...value] : [value],
    ]),
  );
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
    const key = `${init.method ?? 'GET'} ${String(url).replace('/api/v1', '')}`;
    const queue = queues[key];
    if (!queue) throw new Error(`unexpected request ${key}`);
    const [status, body] = queue.length > 1 ? queue.shift() : queue[0];
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

describe('apiRequest', () => {
  it('calls the versioned API with credentials and returns parsed JSON', async () => {
    const fetchSpy = respondWith(200, { status: 'ok' });

    await expect(apiRequest('/health')).resolves.toEqual({ status: 'ok' });
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('/api/v1/health');
    expect(init).toMatchObject({ method: 'GET', credentials: 'include', body: undefined });
    expect(init.headers).not.toHaveProperty('Content-Type');
  });

  it('serializes JSON bodies and sends the CSRF token on state-changing requests', async () => {
    const fetchSpy = routeFetch({
      'GET /auth/csrf': [200, { csrfToken: 'tok-1' }],
      'POST /things': [201, { id: 1 }],
    });

    await apiRequest('/things', { method: 'POST', body: { name: 'A' } });
    const [url, init] = fetchSpy.mock.calls[1];
    expect(url).toBe('/api/v1/things');
    expect(init.body).toBe('{"name":"A"}');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(init.headers['X-CSRF-Token']).toBe('tok-1');
  });

  it('throws ApiError built from the server error envelope', async () => {
    respondWith(404, {
      error: { code: 'NOT_FOUND', message: 'Not here.', requestId: 'req-1' },
    });

    const error = await apiRequest('/missing').catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
      message: 'Not here.',
      requestId: 'req-1',
    });
  });

  it('throws a generic ApiError when the error body is not JSON', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('<html>Bad gateway</html>', { status: 502 }),
    );

    await expect(apiRequest('/health')).rejects.toMatchObject({ status: 502, code: 'HTTP_ERROR' });
  });

  it('maps network failures to NETWORK_ERROR', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(apiRequest('/health')).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });
});

describe('CSRF and session refresh', () => {
  const unauthenticated = [
    401,
    { error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } },
  ];

  it('refreshes once on 401 and retries the request', async () => {
    const fetchSpy = routeFetch({
      'GET /auth/me': [unauthenticated, [200, { user: { id: '1' } }]],
      'GET /auth/csrf': [200, { csrfToken: 'tok' }],
      'POST /auth/refresh': [204],
    });
    await expect(apiRequest('/auth/me')).resolves.toEqual({ user: { id: '1' } });
    const paths = fetchSpy.mock.calls.map(([url, init]) => `${init.method} ${url}`);
    expect(paths).toEqual([
      'GET /api/v1/auth/me',
      'GET /api/v1/auth/csrf',
      'POST /api/v1/auth/refresh',
      'GET /api/v1/auth/me',
    ]);
  });

  it('never refreshes the staff session for a store shopper 401', async () => {
    const fetchSpy = routeFetch({
      'GET /auth/csrf': [200, { csrfToken: 'tok' }],
      'POST /storefronts/elora/account/login': [
        401,
        { error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' } },
      ],
      'GET /storefronts/elora/account/addresses': [
        401,
        { error: { code: 'CUSTOMER_UNAUTHENTICATED', message: 'Sign in.' } },
      ],
    });
    const expired = vi.fn();
    onSessionExpired(expired);
    await expect(
      apiRequest('/storefronts/elora/account/login', { method: 'POST', body: {} }),
    ).rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    await expect(apiRequest('/storefronts/elora/account/addresses')).rejects.toMatchObject({
      code: 'CUSTOMER_UNAUTHENTICATED',
    });
    expect(fetchSpy.mock.calls.some(([url]) => url === '/api/v1/auth/refresh')).toBe(false);
    expect(expired).not.toHaveBeenCalled();
  });

  it('shares one refresh between concurrent 401s', async () => {
    const fetchSpy = routeFetch({
      'GET /a': [unauthenticated, unauthenticated, [200, { ok: 'a' }]],
      'GET /auth/csrf': [200, { csrfToken: 'tok' }],
      'POST /auth/refresh': [204],
    });
    const results = await Promise.all([apiRequest('/a'), apiRequest('/a')]);
    expect(results).toEqual([{ ok: 'a' }, { ok: 'a' }]);
    const refreshes = fetchSpy.mock.calls.filter(([url]) => url === '/api/v1/auth/refresh');
    expect(refreshes).toHaveLength(1);
  });

  it('retries after a 409 refresh conflict (another tab refreshed first)', async () => {
    routeFetch({
      'GET /a': [unauthenticated, [200, { ok: true }]],
      'GET /auth/csrf': [200, { csrfToken: 'tok' }],
      'POST /auth/refresh': [409, { error: { code: 'REFRESH_CONFLICT', message: 'Retry.' } }],
    });
    await expect(apiRequest('/a')).resolves.toEqual({ ok: true });
  });

  it('notifies session-expired listeners when refresh fails, and throws 401', async () => {
    routeFetch({
      'GET /a': unauthenticated,
      'GET /auth/csrf': [200, { csrfToken: 'tok' }],
      'POST /auth/refresh': unauthenticated,
    });
    const listener = vi.fn();
    onSessionExpired(listener);
    await expect(apiRequest('/a')).rejects.toMatchObject({ status: 401 });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('never refreshes for login failures', async () => {
    const fetchSpy = routeFetch({
      'GET /auth/csrf': [200, { csrfToken: 'tok' }],
      'POST /auth/login': [
        401,
        { error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' } },
      ],
    });
    await expect(apiRequest('/auth/login', { method: 'POST', body: {} })).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(fetchSpy.mock.calls.some(([url]) => url === '/api/v1/auth/refresh')).toBe(false);
  });

  it('fetches a new CSRF token once after CSRF_INVALID, and keeps rotated tokens', async () => {
    const fetchSpy = routeFetch({
      'GET /auth/csrf': [
        [200, { csrfToken: 'old' }],
        [200, { csrfToken: 'fresh' }],
      ],
      'POST /auth/login': [
        [
          403,
          { error: { code: 'CSRF_INVALID', message: 'Security token is missing or invalid.' } },
        ],
        [200, { user: { id: '1' }, csrfToken: 'rotated' }],
      ],
      'POST /x': [200, {}],
    });
    await apiRequest('/auth/login', { method: 'POST', body: {} });
    await apiRequest('/x', { method: 'POST', body: {} });
    const tokens = fetchSpy.mock.calls
      .filter(([, init]) => init.method === 'POST')
      .map(([, init]) => init.headers['X-CSRF-Token']);
    expect(tokens).toEqual(['old', 'fresh', 'rotated']);
  });
});
