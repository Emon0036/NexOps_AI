import { expect, test } from '@playwright/test';

test('backend health endpoint is reachable through the dev proxy', async ({ request }) => {
  const res = await request.get('/api/v1/health');

  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: 'ok' });
});

test('proxied unknown API route returns the 404 error envelope', async ({ request }) => {
  const res = await request.get('/api/v1/does-not-exist');

  expect(res.status()).toBe(404);
  expect((await res.json()).error.code).toBe('NOT_FOUND');
});

test('readiness reports ready with the isolated test database', async ({ request }) => {
  const res = await request.get('/api/v1/health/ready');

  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: 'ready' });
});

test('state-changing API calls without the app Origin and CSRF token are refused', async ({
  request,
}) => {
  const res = await request.post('/api/v1/auth/login', {
    headers: { Origin: 'https://evil.example' },
    data: { email: 'a@example.test', password: 'whatever-it-is' },
  });
  expect(res.status()).toBe(403);
  expect((await res.json()).error.code).toBe('ORIGIN_NOT_ALLOWED');
});
