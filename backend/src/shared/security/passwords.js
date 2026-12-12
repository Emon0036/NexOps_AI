import bcrypt from 'bcrypt';
import { z } from 'zod';

/** bcrypt only uses the first 72 bytes; longer passwords are rejected, never truncated. */
export const PASSWORD_MAX_BYTES = 72;
export const PASSWORD_MIN_LENGTH = 10;

/** A short blocklist of the most common passwords that pass the length rule. */
const COMMON_PASSWORDS = new Set([
  '1234567890',
  '0123456789',
  '12345678910',
  'qwertyuiop',
  'password12',
  'password123',
  'password1234',
  'passw0rd123',
  'iloveyou12',
  'admin12345',
  'welcome123',
  'abcdefghij',
  'aaaaaaaaaa',
  'letmein123',
  'qwerty1234',
  '1q2w3e4r5t',
  'bangladesh',
  'bangladesh1',
]);

/** Policy for a new password. Messages never echo the password. */
export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters.`)
  .refine((value) => Buffer.byteLength(value, 'utf8') <= PASSWORD_MAX_BYTES, {
    message: `Use at most ${PASSWORD_MAX_BYTES} bytes (shorter, or fewer special characters).`,
  })
  .refine((value) => value.trim().length > 0, { message: 'Password cannot be only spaces.' })
  .refine((value) => !COMMON_PASSWORDS.has(value.toLowerCase()), {
    message: 'This password is too common. Choose another.',
  });

/**
 * Any presented password (login, current password): bounded so a huge input cannot be used to
 * waste server time, but not policy-checked, so the error stays generic.
 */
export const presentedPasswordSchema = z.string().min(1).max(256);

/**
 * @param {string} password  Must already satisfy newPasswordSchema.
 * @param {number} cost
 */
export function hashPassword(password, cost) {
  return bcrypt.hash(password, cost);
}

// Compared against when the account does not exist, so response time does not reveal whether
// an email is registered. Generated once per process at the configured cost.
let dummyHash;

/**
 * Verifies a password. Passwords over 72 bytes never match (bcrypt would compare only a prefix).
 * @param {string} password
 * @param {string | null | undefined} hash  null when the account does not exist.
 * @param {number} cost  Used for the dummy comparison.
 */
export async function verifyPassword(password, hash, cost) {
  const tooLong = Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES;
  if (!hash) {
    dummyHash ??= await bcrypt.hash('dummy-password-for-timing', cost);
    await bcrypt.compare('not-the-password', dummyHash);
    return false;
  }
  const matches = await bcrypt.compare(tooLong ? '' : password, hash);
  return matches && !tooLong;
}
