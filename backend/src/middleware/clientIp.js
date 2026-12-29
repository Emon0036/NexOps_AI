import { isIP } from 'node:net';

/**
 * Takes the visitor's address from a header the hosting platform always overwrites (Cloudflare's
 * CF-Connecting-IP on Render), because the number of proxies there is not documented and a wrong
 * TRUST_PROXY_HOPS would give all visitors one shared rate limit. Only enable it on a host that
 * can be reached solely through that proxy; elsewhere a visitor could write the header themselves.
 * Without a valid header, Express's own `req.ip` (TRUST_PROXY_HOPS) stays in force.
 * @param {string} header  Lower-case header name.
 */
export function clientIpFromHeader(header) {
  return function setClientIp(req, res, next) {
    const value = req.headers[header];
    if (typeof value === 'string' && isIP(value)) {
      Object.defineProperty(req, 'ip', { value, configurable: true, enumerable: true });
    }
    next();
  };
}
