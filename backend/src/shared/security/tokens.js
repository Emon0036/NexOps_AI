import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';

const encoder = new TextEncoder();
const ID_PATTERN = /^[1-9]\d{0,19}$/;

/** A new opaque token: 32 random bytes, base64url. */
export function randomToken() {
  return randomBytes(32).toString('base64url');
}

/**
 * SHA-256 of an opaque token, as stored in MySQL (BINARY(32)). Tokens are high-entropy random
 * values, so a fast hash is appropriate (unlike passwords).
 * @param {string} token
 */
export function hashToken(token) {
  return createHash('sha256').update(token, 'utf8').digest();
}

/**
 * Constant-time comparison of two strings.
 * @param {string} a
 * @param {string} b
 */
export function safeEqual(a, b) {
  const left = Buffer.from(String(a), 'utf8');
  const right = Buffer.from(String(b), 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * HMAC-SHA256 of a value with a server secret, base64url.
 * @param {string} secret
 * @param {string} value
 */
export function hmac(secret, value) {
  return createHmac('sha256', secret).update(value, 'utf8').digest('base64url');
}

/**
 * Signs the short-lived access token. It carries only the user and session IDs: never roles,
 * business IDs or other claims the server must look up itself.
 * @param {import('../../config/env.js').AuthConfig} auth
 * @param {{ userId: string, sessionId: string }} subject
 */
export function signAccessToken(auth, { userId, sessionId }) {
  return new SignJWT({ sid: String(sessionId) })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(String(userId))
    .setIssuer(auth.jwtIssuer)
    .setAudience(auth.jwtAudience)
    .setIssuedAt()
    .setExpirationTime(`${auth.accessTokenTtlSeconds}s`)
    .setJti(randomBytes(16).toString('base64url'))
    .sign(encoder.encode(auth.jwtAccessSecret));
}

/**
 * Verifies signature, algorithm (HS256 only), issuer, audience, expiry and claim shapes.
 * Returns null for any invalid token; the caller must still check the session in MySQL.
 * @param {import('../../config/env.js').AuthConfig} auth
 * @param {string | undefined} token
 * @returns {Promise<{ userId: string, sessionId: string } | null>}
 */
export async function verifyAccessToken(auth, token) {
  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) return null;
  try {
    const { payload, protectedHeader } = await jwtVerify(
      token,
      encoder.encode(auth.jwtAccessSecret),
      {
        algorithms: ['HS256'],
        issuer: auth.jwtIssuer,
        audience: auth.jwtAudience,
        requiredClaims: ['sub', 'sid', 'iat', 'exp', 'jti'],
        clockTolerance: 5,
      },
    );
    if (protectedHeader.typ !== 'JWT') return null;
    if (!ID_PATTERN.test(payload.sub ?? '') || !ID_PATTERN.test(String(payload.sid))) return null;
    return { userId: payload.sub, sessionId: String(payload.sid) };
  } catch {
    return null;
  }
}
