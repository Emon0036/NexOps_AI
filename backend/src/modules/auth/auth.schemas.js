import { z } from 'zod';
import { newPasswordSchema, presentedPasswordSchema } from '../../shared/security/passwords.js';

// eslint-disable-next-line no-control-regex -- deliberately matches control characters to reject them.
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** Normalized email: trimmed and lower-cased before validation and storage. */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'Email is too long.')
  .pipe(z.email('Enter a valid email address.'));

const nameSchema = z
  .string()
  .trim()
  .min(1, 'Enter your name.')
  .max(100, 'Use at most 100 characters.')
  .refine((value) => !CONTROL_CHARS.test(value), { message: 'Name contains invalid characters.' });

// Strict objects: unknown fields such as role, user_id or status are rejected (400), never
// silently ignored, so they cannot be mass-assigned.
export const registerBody = z.strictObject({
  name: nameSchema,
  email: emailSchema,
  password: newPasswordSchema,
});

export const loginBody = z.strictObject({
  email: emailSchema,
  password: presentedPasswordSchema,
});

export const changePasswordBody = z.strictObject({
  currentPassword: presentedPasswordSchema,
  newPassword: newPasswordSchema,
});

export const emptyBody = z.strictObject({});
