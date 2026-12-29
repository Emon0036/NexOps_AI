import { resolve4 } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { AppError } from '../../shared/errors.js';

const blocked = new BlockList();
for (const [network, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
])
  blocked.addSubnet(network, bits);
const unsafe = () =>
  new AppError(422, 'ORIGIN_BLOCKED', 'Use an approved public HTTPS shop origin without a path.');
const unavailable = () =>
  new AppError(
    502,
    'SHOP_UNAVAILABLE',
    'Shop request failed. Check read permissions, credentials and availability.',
  );

export async function destination(origin, allowed, resolve = resolve4) {
  let url;
  try {
    url = new URL(origin);
  } catch {
    throw unsafe();
  }
  if (
    !allowed.includes(origin) ||
    url.origin !== origin ||
    url.protocol !== 'https:' ||
    url.port ||
    isIP(url.hostname) ||
    !/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(url.hostname)
  )
    throw unsafe();
  const addresses = await resolve(url.hostname);
  if (!addresses.length || addresses.some((ip) => isIP(ip) !== 4 || blocked.check(ip)))
    throw unsafe();
  return { hostname: url.hostname, address: addresses[0] };
}

// Connect to the validated IPv4 literal, retaining the approved Host, SNI and certificate name.
// A fresh non-pooled connection per GET; redirects are never followed.
export async function wooGet(config, credentials, path) {
  const { origin, key, secret } = credentials;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const { hostname, address } = await Promise.race([
      destination(origin, config.commerce.origins),
      new Promise((_, reject) =>
        controller.signal.addEventListener('abort', () => reject(unavailable()), { once: true }),
      ),
    ]);
    return await new Promise((resolve, reject) => {
      const req = request(
        {
          hostname: address,
          servername: hostname,
          agent: false,
          signal: controller.signal,
          path: '/wp-json/wc/v3/' + path,
          auth: key + ':' + secret,
          headers: { Host: hostname, Accept: 'application/json' },
        },
        (res) => {
          if (res.statusCode !== 200) {
            res.destroy();
            reject(unavailable());
            return;
          }
          const chunks = [];
          let length = 0;
          res.on('error', reject);
          res.on('data', (chunk) => {
            length += chunk.length;
            if (length > 2_000_000) {
              res.destroy();
              reject(unavailable());
            } else chunks.push(chunk);
          });
          res.on('end', () => {
            try {
              resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
            } catch {
              reject(unavailable());
            }
          });
        },
      );
      req.on('error', reject);
      req.end();
    });
  } catch (error) {
    throw error instanceof AppError ? error : unavailable();
  } finally {
    clearTimeout(timer);
  }
}
export async function testShop(config, credentials) {
  for (const resource of ['products', 'orders']) {
    const rows = await wooGet(
      config,
      credentials,
      resource + '?per_page=1&context=edit&_fields=id',
    );
    if (!Array.isArray(rows)) throw unavailable();
  }
}
