import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { expect, it, vi } from 'vitest';
import { request } from 'node:https';
import { resolve4 } from 'node:dns/promises';
import { destination, testShop, wooGet } from '../src/modules/external/woo.js';
import { normalize } from '../src/modules/external/adapters.js';
import { seal, open } from '../src/modules/external/external.repository.js';
vi.mock('node:https', () => ({ request: vi.fn() }));
vi.mock('node:dns/promises', () => ({ resolve4: vi.fn() }));
const origin = 'https://store.example.org';
const config = { commerce: { key: Buffer.alloc(32, 4).toString('base64'), origins: [origin] } };
const credentials = { origin, key: 'test-key', secret: 'test-secret' };
it('rejects unapproved, non-HTTPS, mixed and private destinations', async () => {
  for (const url of [
    'http://shop.example.org',
    'https://127.0.0.1',
    'https://[::1]',
    'https://shop.example.org/a',
    'https://user@shop.example.org',
    'https://shop.example.org:8080',
  ]) {
    await expect(destination(url, [url])).rejects.toMatchObject({ code: 'ORIGIN_BLOCKED' });
  }
  await expect(destination(origin, [])).rejects.toMatchObject({ code: 'ORIGIN_BLOCKED' });
  for (const ip of [
    '127.0.0.1',
    '0.0.0.0',
    '10.1.2.3',
    '169.254.169.254',
    '172.16.1.1',
    '192.168.1.1',
    '100.64.0.2',
    '::1',
    '::ffff:127.0.0.1',
    '224.1.1.1',
  ]) {
    await expect(destination(origin, [origin], async () => ['8.8.8.8', ip])).rejects.toMatchObject({
      code: 'ORIGIN_BLOCKED',
    });
  }
});
it('pins each Woo read to checked IP with TLS hostname and auth; refuses redirects and DNS changes', async () => {
  resolve4.mockResolvedValue(['8.8.8.8']);
  let status = 200;
  request.mockImplementation((options, callback) => {
    const req = new EventEmitter();
    req.end = () =>
      callback(Object.assign(Readable.from([Buffer.from('[]')]), { statusCode: status }));
    return req;
  });
  await testShop(config, credentials);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[0][0]).toMatchObject({
    hostname: '8.8.8.8',
    servername: 'store.example.org',
    agent: false,
    auth: 'test-key:test-secret',
    headers: { Host: 'store.example.org' },
  });
  expect(request.mock.calls[1][0].path).toContain('/wc/v3/orders?');
  status = 302;
  await expect(wooGet(config, credentials, 'orders')).rejects.toMatchObject({
    code: 'SHOP_UNAVAILABLE',
  });
  resolve4.mockResolvedValue(['127.0.0.1']);
  await expect(wooGet(config, credentials, 'orders')).rejects.toMatchObject({
    code: 'ORIGIN_BLOCKED',
  });
  expect(request).toHaveBeenCalledTimes(3);
});
it('binds encrypted data to this tenant and credential purpose', () => {
  const encrypted = seal(config, '1:woo:A', credentials);
  expect(open(config, '1:woo:A', encrypted)).toEqual(credentials);
  expect(() => open(config, '2:woo:A', encrypted)).toThrow();
  expect(() => open(config, '1:woo:A:payload', encrypted)).toThrow();
});
it('keeps the stored form of orders without variants, and tells variants of one product apart', () => {
  const base = {
    id: 'A1',
    updatedAt: '2025-01-01T00:00:00Z',
    status: 'pending',
    currency: 'BDT',
    discount: '0',
    deliveryFee: '0',
    total: '30',
  };
  const line = (extra) => ({ id: '7', sku: 'S', quantity: 1, unitPrice: '10', ...extra });
  // Event digests are taken from this text: a new key would make old orders look new.
  expect(JSON.stringify(normalize('custom', { ...base, total: '10', items: [line()] }).items)).toBe(
    '[{"id":"7","sku":"S","quantity":1,"unitPrice":"10.00"}]',
  );
  const items = [
    line({ variantId: 'M', sku: 'S-M' }),
    line({ variantId: 'L', sku: 'S-L' }),
    line(),
  ];
  expect(normalize('custom', { ...base, items }).items.map((i) => i.variantId)).toEqual([
    undefined,
    'L',
    'M',
  ]);
  expect(() => normalize('custom', { ...base, items: [items[0], items[0], items[1]] })).toThrow();
});
